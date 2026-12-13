//! VaultWork streaming milestone escrow (Soroban).
//!
//! One contract instance = one streaming gig. The client initializes the
//! stream with a freelancer, a token (any Soroban token / Stellar Asset
//! Contract, e.g. native XLM or USDC), a total amount and a
//! `[start_time, end_time]` window (unix seconds), then funds the full
//! total up front. From `start_time` the money vests **linearly per
//! second**:
//!
//! * `withdraw` — the freelancer pulls the vested-but-not-yet-withdrawn
//!   amount at any moment. Withdrawing twice in a row pays nothing the
//!   second time (`NothingToWithdraw`): the withdrawn counter is updated
//!   before the transfer, in the same invocation.
//! * `cancel` — the client stops the stream. The unvested remainder is
//!   refunded to the client immediately; whatever had already vested
//!   stays in the contract and remains withdrawable by the freelancer.
//!   Vesting freezes at the cancel timestamp, so a cancelled stream can
//!   never vest further.
//!
//! The client can never claw back vested money, and the freelancer can
//! never take unvested money early — both are enforced by the vesting
//! math in this contract, not by a middleman.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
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
    InvalidAmount = 3,
    InvalidWindow = 4,
    PartiesNotDistinct = 5,
    AlreadyFunded = 6,
    NotFunded = 7,
    NothingToWithdraw = 8,
    AlreadyCancelled = 9,
    StreamAlreadyEnded = 10,
    InvalidToken = 11,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StreamState {
    pub client: Address,
    pub freelancer: Address,
    pub token: Address,
    pub total_amount: i128,
    pub start_time: u64,
    pub end_time: u64,
    pub funded: bool,
    pub cancelled: bool,
    /// Vested amount frozen at cancel time (0 while not cancelled).
    pub frozen_vested: i128,
    pub withdrawn_amount: i128,
    pub refunded_amount: i128,
    /// Ledger timestamp the numbers below were computed at.
    pub now: u64,
    /// Total vested so far (frozen after cancel, capped at total).
    pub vested_amount: i128,
    /// Vested minus already withdrawn — what `withdraw` would pay now.
    pub withdrawable_amount: i128,
    /// Total minus vested — what `cancel` would refund now (0 if cancelled).
    pub unvested_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Init {
    #[topic]
    pub client: Address,
    #[topic]
    pub freelancer: Address,
    pub token: Address,
    pub total_amount: i128,
    pub start_time: u64,
    pub end_time: u64,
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
pub struct Withdraw {
    #[topic]
    pub freelancer: Address,
    pub amount: i128,
    pub withdrawn_total: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cancel {
    #[topic]
    pub client: Address,
    pub vested_amount: i128,
    pub refunded_amount: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Client,
    Freelancer,
    Token,
    TotalAmount,
    StartTime,
    EndTime,
    Funded,
    Cancelled,
    FrozenVested,
    Withdrawn,
    Refunded,
}

#[contract]
pub struct VaultWorkStreaming;

#[contractimpl]
impl VaultWorkStreaming {
    /// Set up the stream. Called once, by the client. `end_time` must be
    /// after `start_time`; both are unix seconds (ledger timestamps).
    pub fn initialize(
        env: Env,
        client: Address,
        freelancer: Address,
        token: Address,
        total_amount: i128,
        start_time: u64,
        end_time: u64,
    ) -> Result<(), Error> {
        client.require_auth();
        if env.storage().instance().has(&DataKey::Client) {
            return Err(Error::AlreadyInitialized);
        }
        if client == freelancer {
            return Err(Error::PartiesNotDistinct);
        }
        if token == client || token == freelancer
            || token == env.current_contract_address() {
            return Err(Error::InvalidToken);
        }
        if total_amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        // Window must end in the future and span at most ~5 years: a
        // past end would vest 100% the moment it is funded.
        if end_time <= start_time
            || end_time <= env.ledger().timestamp()
            || end_time - start_time > 5 * 365 * 24 * 3600 {
            return Err(Error::InvalidWindow);
        }

        let store = env.storage().instance();
        store.set(&DataKey::Client, &client);
        store.set(&DataKey::Freelancer, &freelancer);
        store.set(&DataKey::Token, &token);
        store.set(&DataKey::TotalAmount, &total_amount);
        store.set(&DataKey::StartTime, &start_time);
        store.set(&DataKey::EndTime, &end_time);
        store.set(&DataKey::Funded, &false);
        store.set(&DataKey::Cancelled, &false);
        store.set(&DataKey::FrozenVested, &0i128);
        store.set(&DataKey::Withdrawn, &0i128);
        store.set(&DataKey::Refunded, &0i128);
        Self::extend_ttl(&env);

        Init {
            client,
            freelancer,
            token,
            total_amount,
            start_time,
            end_time,
        }
        .publish(&env);
        Ok(())
    }

    /// Client deposits the full total into the contract. One-shot.
    pub fn fund(env: Env) -> Result<(), Error> {
        let client = Self::client(&env)?;
        client.require_auth();
        if Self::is_funded(&env) {
            return Err(Error::AlreadyFunded);
        }
        let total = Self::total(&env)?;
        let token_id = Self::token(&env)?;
        token::Client::new(&env, &token_id).transfer(
            &client,
            &env.current_contract_address(),
            &total,
        );
        env.storage().instance().set(&DataKey::Funded, &true);
        Self::extend_ttl(&env);
        Fund {
            client,
            total_amount: total,
        }
        .publish(&env);
        Ok(())
    }

    /// Freelancer pulls everything vested so far that has not been
    /// withdrawn yet. Returns the amount paid. Reverts with
    /// `NothingToWithdraw` when nothing new has vested — a second
    /// immediate withdraw can never double-pay.
    pub fn withdraw(env: Env) -> Result<i128, Error> {
        let freelancer = Self::freelancer(&env)?;
        freelancer.require_auth();
        if !Self::is_funded(&env) {
            return Err(Error::NotFunded);
        }
        let vested = Self::vested(&env)?;
        let withdrawn = Self::withdrawn(&env);
        let amount = vested - withdrawn;
        if amount <= 0 {
            return Err(Error::NothingToWithdraw);
        }
        // Update the counter before transferring: double-withdraw is
        // structurally impossible, not just checked.
        env.storage()
            .instance()
            .set(&DataKey::Withdrawn, &(withdrawn + amount));
        let token_id = Self::token(&env)?;
        token::Client::new(&env, &token_id).transfer(
            &env.current_contract_address(),
            &freelancer,
            &amount,
        );
        Self::extend_ttl(&env);
        Withdraw {
            freelancer,
            amount,
            withdrawn_total: withdrawn + amount,
        }
        .publish(&env);
        Ok(amount)
    }

    /// Client cancels the stream: the unvested remainder is refunded to
    /// the client now, vesting freezes, and the already-vested part
    /// stays withdrawable by the freelancer. Returns the refunded amount.
    pub fn cancel(env: Env) -> Result<i128, Error> {
        let client = Self::client(&env)?;
        client.require_auth();
        if !Self::is_funded(&env) {
            return Err(Error::NotFunded);
        }
        if Self::is_cancelled(&env) {
            return Err(Error::AlreadyCancelled);
        }
        let total = Self::total(&env)?;
        let vested = Self::vested(&env)?;
        if vested >= total {
            return Err(Error::StreamAlreadyEnded);
        }
        let refund = total - vested;
        let store = env.storage().instance();
        store.set(&DataKey::Cancelled, &true);
        store.set(&DataKey::FrozenVested, &vested);
        store.set(&DataKey::Refunded, &refund);
        let token_id = Self::token(&env)?;
        token::Client::new(&env, &token_id).transfer(
            &env.current_contract_address(),
            &client,
            &refund,
        );
        Self::extend_ttl(&env);
        Cancel {
            client,
            vested_amount: vested,
            refunded_amount: refund,
        }
        .publish(&env);
        Ok(refund)
    }

    /// Permissionless TTL bump so a long stream never archives.
    pub fn bump_ttl(env: Env) {
        Self::extend_ttl(&env);
    }

    /// Vested amount right now (frozen after cancel, capped at total).
    pub fn vested_amount(env: Env) -> Result<i128, Error> {
        Self::vested(&env)
    }

    /// Full stream state with live vesting numbers, for proof pages,
    /// dashboards and the ticking-counter UI.
    pub fn get_state(env: Env) -> Result<StreamState, Error> {
        let total = Self::total(&env)?;
        let vested = Self::vested(&env)?;
        let withdrawn = Self::withdrawn(&env);
        let cancelled = Self::is_cancelled(&env);
        Ok(StreamState {
            client: Self::client(&env)?,
            freelancer: Self::freelancer(&env)?,
            token: Self::token(&env)?,
            total_amount: total,
            start_time: Self::start_time(&env)?,
            end_time: Self::end_time(&env)?,
            funded: Self::is_funded(&env),
            cancelled,
            frozen_vested: Self::frozen_vested(&env),
            withdrawn_amount: withdrawn,
            refunded_amount: Self::refunded(&env),
            now: env.ledger().timestamp(),
            vested_amount: vested,
            withdrawable_amount: vested - withdrawn,
            unvested_amount: if cancelled { 0 } else { total - vested },
        })
    }
}

impl VaultWorkStreaming {
    fn extend_ttl(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Linear vesting: 0 before start, total at/after end,
    /// `total * elapsed / duration` in between (integer floor — the
    /// freelancer can never get a stroop more than time has earned).
    /// After cancel, the frozen amount wins forever.
    fn vested(env: &Env) -> Result<i128, Error> {
        if Self::is_cancelled(env) {
            return Ok(Self::frozen_vested(env));
        }
        let total = Self::total(env)?;
        let start = Self::start_time(env)?;
        let end = Self::end_time(env)?;
        let now = env.ledger().timestamp();
        if now <= start {
            return Ok(0);
        }
        if now >= end {
            return Ok(total);
        }
        let elapsed = (now - start) as i128;
        let duration = (end - start) as i128;
        // Overflow-safe floor(total * elapsed / duration): decompose so
        // no intermediate exceeds ~total (duration is capped at init).
        Ok(total / duration * elapsed + (total % duration) * elapsed / duration)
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

    fn token(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .ok_or(Error::NotInitialized)
    }

    fn total(env: &Env) -> Result<i128, Error> {
        env.storage()
            .instance()
            .get(&DataKey::TotalAmount)
            .ok_or(Error::NotInitialized)
    }

    fn start_time(env: &Env) -> Result<u64, Error> {
        env.storage()
            .instance()
            .get(&DataKey::StartTime)
            .ok_or(Error::NotInitialized)
    }

    fn end_time(env: &Env) -> Result<u64, Error> {
        env.storage()
            .instance()
            .get(&DataKey::EndTime)
            .ok_or(Error::NotInitialized)
    }

    fn is_funded(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Funded)
            .unwrap_or(false)
    }

    fn is_cancelled(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Cancelled)
            .unwrap_or(false)
    }

    fn frozen_vested(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::FrozenVested)
            .unwrap_or(0)
    }

    fn withdrawn(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::Withdrawn)
            .unwrap_or(0)
    }

    fn refunded(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::Refunded)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test;
