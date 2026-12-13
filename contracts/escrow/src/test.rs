use super::*;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{token, vec, Env};

struct Fixture {
    env: Env,
    client: Address,
    freelancer: Address,
    arbiter: Address,
    token: Address,
    escrow: Address,
}

fn setup(milestones: &[i128]) -> (Fixture, VaultWorkEscrowClient<'static>, token::Client<'static>) {
    let env = Env::default();
    env.mock_all_auths();

    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let token_admin = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(token_admin.clone());
    let token_id = sac.address();
    let total: i128 = milestones.iter().sum();
    token::StellarAssetClient::new(&env, &token_id).mint(&client, &total);

    let escrow = env.register(VaultWorkEscrow, ());
    let escrow_client = VaultWorkEscrowClient::new(&env, &escrow);
    escrow_client.initialize(
        &client,
        &freelancer,
        &arbiter,
        &token_id,
        &total,
        &Vec::from_slice(&env, milestones),
    );

    let token_client = token::Client::new(&env, &token_id);
    (
        Fixture {
            env,
            client,
            freelancer,
            arbiter,
            token: token_id,
            escrow,
        },
        escrow_client,
        token_client,
    )
}

#[test]
fn full_flow_release_dispute_refund() {
    let (f, escrow, token) = setup(&[100, 200, 300]);

    let state = escrow.get_state();
    assert_eq!(state.client, f.client);
    assert_eq!(state.freelancer, f.freelancer);
    assert_eq!(state.arbiter, f.arbiter);
    assert_eq!(state.token, f.token);
    assert_eq!(state.total_amount, 600);
    assert!(!state.funded);
    assert_eq!(state.milestones.len(), 3);

    escrow.fund();
    assert!(escrow.get_state().funded);
    assert_eq!(token.balance(&f.client), 0);
    assert_eq!(token.balance(&f.escrow), 600);

    // Milestone 0: normal client approval.
    escrow.approve_release(&f.client, &0);
    assert_eq!(token.balance(&f.freelancer), 100);
    assert_eq!(token.balance(&f.escrow), 500);

    // Milestone 1: dispute, arbiter sides with the freelancer.
    escrow.dispute_resolve(&1, &true);
    assert_eq!(token.balance(&f.freelancer), 300);
    assert_eq!(token.balance(&f.escrow), 300);

    // Milestone 2: arbiter refunds the client.
    escrow.refund(&f.arbiter, &2);
    assert_eq!(token.balance(&f.client), 300);
    assert_eq!(token.balance(&f.escrow), 0);

    let state = escrow.get_state();
    assert!(state.milestones.get(0).unwrap().released);
    assert!(state.milestones.get(1).unwrap().released);
    assert!(state.milestones.get(2).unwrap().refunded);
}

#[test]
fn double_release_fails() {
    let (f, escrow, _token) = setup(&[100, 100]);
    escrow.fund();
    escrow.approve_release(&f.client, &0);
    // Same milestone again, by client and by arbiter: both rejected.
    assert_eq!(
        escrow.try_approve_release(&f.client, &0),
        Err(Ok(Error::MilestoneAlreadySettled))
    );
    assert_eq!(
        escrow.try_dispute_resolve(&0, &false),
        Err(Ok(Error::MilestoneAlreadySettled))
    );
    assert_eq!(
        escrow.try_refund(&f.arbiter, &0),
        Err(Ok(Error::MilestoneAlreadySettled))
    );
}

#[test]
fn unauthorized_release_and_refund_fail() {
    let (f, escrow, token) = setup(&[100, 100]);
    escrow.fund();

    // Freelancer cannot release to themselves.
    assert_eq!(
        escrow.try_approve_release(&f.freelancer, &0),
        Err(Ok(Error::Unauthorized))
    );
    // Client cannot refund itself.
    assert_eq!(
        escrow.try_refund(&f.client, &0),
        Err(Ok(Error::Unauthorized))
    );
    // A random third party can do neither.
    let stranger = Address::generate(&f.env);
    assert_eq!(
        escrow.try_approve_release(&stranger, &0),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(
        escrow.try_refund(&stranger, &0),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(token.balance(&f.escrow), 200);
}

#[test]
fn release_without_auth_signature_fails() {
    let (f, escrow, _token) = setup(&[100]);
    escrow.fund();
    // Drop mocked auths: even naming the client as caller is not enough
    // without the client's actual authorization.
    f.env.set_auths(&[]);
    assert!(escrow.try_approve_release(&f.client, &0).is_err());
}

#[test]
fn freelancer_voluntary_refund_and_arbiter_release() {
    let (f, escrow, token) = setup(&[50, 70]);
    escrow.fund();
    // Freelancer gives milestone 0 back voluntarily.
    escrow.refund(&f.freelancer, &0);
    assert_eq!(token.balance(&f.client), 50);
    // Arbiter releases milestone 1 (client ghosted after delivery).
    escrow.approve_release(&f.arbiter, &1);
    assert_eq!(token.balance(&f.freelancer), 70);
    assert_eq!(token.balance(&f.escrow), 0);
}

#[test]
fn guards_not_funded_double_fund_bad_index() {
    let (f, escrow, _token) = setup(&[100]);
    assert_eq!(
        escrow.try_approve_release(&f.client, &0),
        Err(Ok(Error::NotFunded))
    );
    escrow.fund();
    assert_eq!(escrow.try_fund(), Err(Ok(Error::AlreadyFunded)));
    assert_eq!(
        escrow.try_approve_release(&f.client, &9),
        Err(Ok(Error::MilestoneNotFound))
    );
}

#[test]
fn initialize_validation() {
    let env = Env::default();
    env.mock_all_auths();
    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let token_id = Address::generate(&env);

    // Milestones must sum to the total.
    let escrow = env.register(VaultWorkEscrow, ());
    let c = VaultWorkEscrowClient::new(&env, &escrow);
    assert_eq!(
        c.try_initialize(
            &client,
            &freelancer,
            &arbiter,
            &token_id,
            &999,
            &vec![&env, 100, 200],
        ),
        Err(Ok(Error::MilestoneSumMismatch))
    );
    // Parties must be distinct.
    assert_eq!(
        c.try_initialize(
            &client,
            &client,
            &arbiter,
            &token_id,
            &100,
            &vec![&env, 100],
        ),
        Err(Ok(Error::PartiesNotDistinct))
    );
    // Zero/negative milestones rejected.
    assert_eq!(
        c.try_initialize(
            &client,
            &freelancer,
            &arbiter,
            &token_id,
            &100,
            &vec![&env, 100, 0],
        ),
        Err(Ok(Error::InvalidMilestones))
    );
    // Happy path, then re-initialize is rejected.
    c.initialize(
        &client,
        &freelancer,
        &arbiter,
        &token_id,
        &100,
        &vec![&env, 100],
    );
    assert_eq!(
        c.try_initialize(
            &client,
            &freelancer,
            &arbiter,
            &token_id,
            &100,
            &vec![&env, 100],
        ),
        Err(Ok(Error::AlreadyInitialized))
    );
}

#[test]
fn hardening_token_and_milestone_cap() {
    let env = Env::default();
    env.mock_all_auths();
    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let token_id = Address::generate(&env);
    let escrow = env.register(VaultWorkEscrow, ());
    let c = VaultWorkEscrowClient::new(&env, &escrow);
    // Token must not be a party.
    assert_eq!(
        c.try_initialize(&client, &freelancer, &arbiter, &client, &100,
            &Vec::from_slice(&env, &[100])),
        Err(Ok(Error::InvalidToken))
    );
    // Milestone count capped at 50.
    let many = Vec::from_slice(&env, &[1i128; 51]);
    assert_eq!(
        c.try_initialize(&client, &freelancer, &arbiter, &token_id, &51, &many),
        Err(Ok(Error::InvalidMilestones))
    );
    c.initialize(&client, &freelancer, &arbiter, &token_id, &100,
        &Vec::from_slice(&env, &[100]));
    c.bump_ttl(); // permissionless, must not revert
}
