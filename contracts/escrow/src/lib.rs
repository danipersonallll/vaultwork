//! VaultWork milestone escrow (Soroban).
//!
//! One contract instance = one gig. The client initializes the escrow with a
//! freelancer, an arbiter, a token (any Soroban token / Stellar Asset
//! Contract, e.g. native XLM or USDC) and a list of milestone amounts that
//! must sum to the total. The client then funds the full total up front, so
//! the freelancer can verify on-chain that the money is real before starting
//! work. Each milestone is then settled exactly once:
//!
//! * `approve_release` — client or arbiter releases it to the freelancer.
//! * `refund` — arbiter refunds it to the client, or the freelancer
//!   voluntarily gives it back to the client.
//! * `dispute_resolve` — arbiter decides a disputed milestone either way.
//!
//! Nobody can move funds alone outside those rules: the client cannot claw
//! money back unilaterally, the freelancer cannot take it unilaterally, and
//! the arbiter can only route a milestone to one of the two parties.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, Vec,
};

/// Extend instance storage TTL when it drops below ~29 days of ledgers
/// (5s/ledger), out to ~173 days (near the network max entry TTL), on
/// every mutating call — a 30-day gig/stream must never archive
/// mid-flight. Anyone can also call `bump_ttl` permissionlessly.
const TTL_THRESHOLD: u32 = 500_000;
const TTL_EXTEND_TO: u32 = 3_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidMilestones = 3,
    MilestoneSumMismatch = 4,
    PartiesNotDistinct = 5,
    AlreadyFunded = 6,
    NotFunded = 7,
    MilestoneNotFound = 8,
    MilestoneAlreadySettled = 9,
    Unauthorized = 10,
    InvalidToken = 11,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub amount: i128,
    /// Paid out to the freelancer.
    pub released: bool,
    /// Paid back to the client.
    pub refunded: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowState {
    pub client: Address,
    pub freelancer: Address,
    pub arbiter: Address,
    pub token: Address,
    pub total_amount: i128,
    pub funded: bool,
    pub milestones: Vec<Milestone>,
}


#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Init {
    #[topic]
    pub client: Address,
    #[topic]
    pub freelancer: Address,
    pub arbiter: Address,
    pub token: Address,
    pub total_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Fund {
    #[topic]
    pub client: Address,
    pub total_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Release {
    #[topic]
    pub caller: Address,
    #[topic]
    pub milestone_index: u32,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refund {
    #[topic]
    pub caller: Address,
    #[topic]
    pub milestone_index: u32,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Dispute {
    #[topic]
    pub arbiter: Address,
    #[topic]
    pub milestone_index: u32,
    pub to_freelancer: bool,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Client,
    Freelancer,
    Arbiter,
    Token,
    TotalAmount,
    Funded,
    Milestones,
}

#[contract]
pub struct VaultWorkEscrow;

#[contractimpl]
impl VaultWorkEscrow {
    /// Set up the escrow. Called once, by the client. `milestone_amounts`
    /// must be non-empty, all positive, and sum exactly to `total_amount`.
    /// All three parties must be distinct addresses.
    pub fn initialize(
        env: Env,
        client: Address,
        freelancer: Address,
        arbiter: Address,
        token: Address,
        total_amount: i128,
        milestone_amounts: Vec<i128>,
    ) -> Result<(), Error> {
        client.require_auth();
        if env.storage().instance().has(&DataKey::Client) {
            return Err(Error::AlreadyInitialized);
        }
        if client == freelancer || client == arbiter || freelancer == arbiter {
            return Err(Error::PartiesNotDistinct);
        }
        if token == client || token == freelancer || token == arbiter
            || token == env.current_contract_address() {
            return Err(Error::InvalidToken);
        }
        if milestone_amounts.is_empty() || milestone_amounts.len() > 50 || total_amount <= 0 {
            return Err(Error::InvalidMilestones);
        }
        let mut sum: i128 = 0;
        let mut milestones = Vec::new(&env);
        for amount in milestone_amounts.iter() {
            if amount <= 0 {
                return Err(Error::InvalidMilestones);
            }
            sum = sum.checked_add(amount).ok_or(Error::InvalidMilestones)?;
            milestones.push_back(Milestone {
                amount,
                released: false,
                refunded: false,
            });
        }
        if sum != total_amount {
            return Err(Error::MilestoneSumMismatch);
        }

        let store = env.storage().instance();
        store.set(&DataKey::Client, &client);
        store.set(&DataKey::Freelancer, &freelancer);
        store.set(&DataKey::Arbiter, &arbiter);
        store.set(&DataKey::Token, &token);
        store.set(&DataKey::TotalAmount, &total_amount);
        store.set(&DataKey::Funded, &false);
        store.set(&DataKey::Milestones, &milestones);
        Self::extend_ttl(&env);

        Init {
            client,
            freelancer,
            arbiter,
            token,
            total_amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Client deposits the full total into the contract. One-shot: funding
    /// twice is rejected, so the locked amount always equals the milestones.
    pub fn fund(env: Env) -> Result<(), Error> {
        let client = Self::client(&env)?;
        client.require_auth();
        if Self::is_funded(&env) {
            return Err(Error::AlreadyFunded);
        }
        let total: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalAmount)
            .ok_or(Error::NotInitialized)?;
        // Checks-effects-interactions: mark funded before the external
        // token call (a failed transfer rolls the whole tx back anyway).
        env.storage().instance().set(&DataKey::Funded, &true);
        let token_id = Self::token(&env)?;
        token::Client::new(&env, &token_id).transfer(
            &client,
            &env.current_contract_address(),
            &total,
        );
        Self::extend_ttl(&env);
        Fund {
            client,
            total_amount: total,
        }
        .publish(&env);
        Ok(())
    }

    /// Release a milestone to the freelancer. Caller must be the client
    /// (normal approval) or the arbiter (e.g. client ghosted after delivery).
    pub fn approve_release(env: Env, caller: Address, milestone_index: u32) -> Result<(), Error> {
        caller.require_auth();
        let client = Self::client(&env)?;
        let arbiter = Self::arbiter(&env)?;
        if caller != client && caller != arbiter {
            return Err(Error::Unauthorized);
        }
        let amount = Self::settle(&env, milestone_index, true)?;
        Release {
            caller,
            milestone_index,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Refund a milestone to the client. Caller must be the arbiter
    /// (work not delivered / dispute outcome) or the freelancer
    /// (voluntary give-back). The client alone can never refund itself.
    pub fn refund(env: Env, caller: Address, milestone_index: u32) -> Result<(), Error> {
        caller.require_auth();
        let freelancer = Self::freelancer(&env)?;
        let arbiter = Self::arbiter(&env)?;
        if caller != arbiter && caller != freelancer {
            return Err(Error::Unauthorized);
        }
        let amount = Self::settle(&env, milestone_index, false)?;
        Refund {
            caller,
            milestone_index,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Arbiter-only dispute settlement: route the milestone to the
    /// freelancer (`to_freelancer = true`) or back to the client.
    pub fn dispute_resolve(
        env: Env,
        milestone_index: u32,
        to_freelancer: bool,
    ) -> Result<(), Error> {
        let arbiter = Self::arbiter(&env)?;
        arbiter.require_auth();
        let amount = Self::settle(&env, milestone_index, to_freelancer)?;
        Dispute {
            arbiter,
            milestone_index,
            to_freelancer,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Permissionless TTL bump so a long gig never archives.
    pub fn bump_ttl(env: Env) {
        Self::extend_ttl(&env);
    }

    /// Full escrow state for proof pages / dashboards.
    pub fn get_state(env: Env) -> Result<EscrowState, Error> {
        let store = env.storage().instance();
        Ok(EscrowState {
            client: Self::client(&env)?,
            freelancer: Self::freelancer(&env)?,
            arbiter: Self::arbiter(&env)?,
            token: Self::token(&env)?,
            total_amount: store
                .get(&DataKey::TotalAmount)
                .ok_or(Error::NotInitialized)?,
            funded: Self::is_funded(&env),
            milestones: store
                .get(&DataKey::Milestones)
                .ok_or(Error::NotInitialized)?,
        })
    }
}

impl VaultWorkEscrow {
    fn extend_ttl(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    fn client(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Client)
            .ok_or(Error::NotInitialized)
    }

    fn freelancer(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Freelancer)
            .ok_or(Error::NotInitialized)
    }

    fn arbiter(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Arbiter)
            .ok_or(Error::NotInitialized)
    }

    fn token(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)
    }

    fn is_funded(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Funded)
            .unwrap_or(false)
    }

    /// Mark a milestone settled and transfer its amount. This is the single
    /// choke point for release/refund/dispute, which is what makes
    /// double-settlement impossible: the flags are checked and set here,
    /// before the transfer, in the same invocation.
    fn settle(env: &Env, milestone_index: u32, to_freelancer: bool) -> Result<i128, Error> {
        if !Self::is_funded(env) {
            return Err(Error::NotFunded);
        }
        let store = env.storage().instance();
        let mut milestones: Vec<Milestone> = store
            .get(&DataKey::Milestones)
            .ok_or(Error::NotInitialized)?;
        let mut milestone = milestones
            .get(milestone_index)
            .ok_or(Error::MilestoneNotFound)?;
        if milestone.released || milestone.refunded {
            return Err(Error::MilestoneAlreadySettled);
        }
        if to_freelancer {
            milestone.released = true;
        } else {
            milestone.refunded = true;
        }
        let amount = milestone.amount;
        milestones.set(milestone_index, milestone);
        store.set(&DataKey::Milestones, &milestones);

        let destination = if to_freelancer {
            Self::freelancer(env)?
        } else {
            Self::client(env)?
        };
        let token_id = Self::token(env)?;
        token::Client::new(env, &token_id).transfer(
            &env.current_contract_address(),
            &destination,
            &amount,
        );
        Self::extend_ttl(env);
        Ok(amount)
    }
}

#[cfg(test)]
mod test;
