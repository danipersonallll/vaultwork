use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token, Env};

const START: u64 = 1_000;
const END: u64 = 1_100; // 100-second stream
const TOTAL: i128 = 1_000; // 10 per second

#[allow(dead_code)]
struct Fixture {
    env: Env,
    client: Address,
    freelancer: Address,
    token: Address,
    stream: Address,
}

fn setup() -> (
    Fixture,
    VaultWorkStreamingClient<'static>,
    token::Client<'static>,
) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);

    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let token_admin = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(token_admin.clone());
    let token_id = sac.address();
    token::StellarAssetClient::new(&env, &token_id).mint(&client, &TOTAL);

    let stream = env.register(VaultWorkStreaming, ());
    let stream_client = VaultWorkStreamingClient::new(&env, &stream);
    stream_client.initialize(&client, &freelancer, &token_id, &TOTAL, &START, &END);

    let token_client = token::Client::new(&env, &token_id);
    (
        Fixture {
            env,
            client,
            freelancer,
            token: token_id,
            stream,
        },
        stream_client,
        token_client,
    )
}

#[test]
fn vesting_math_linear_per_second() {
    let (f, stream, _token) = setup();
    stream.fund();

    // At start: nothing vested yet.
    assert_eq!(stream.vested_amount(), 0);
    // Quarter, half, three quarters.
    f.env.ledger().set_timestamp(START + 25);
    assert_eq!(stream.vested_amount(), 250);
    f.env.ledger().set_timestamp(START + 50);
    assert_eq!(stream.vested_amount(), 500);
    f.env.ledger().set_timestamp(START + 75);
    assert_eq!(stream.vested_amount(), 750);
    // At and after end: capped at total, never more.
    f.env.ledger().set_timestamp(END);
    assert_eq!(stream.vested_amount(), 1_000);
    f.env.ledger().set_timestamp(END + 10_000);
    assert_eq!(stream.vested_amount(), 1_000);

    let state = stream.get_state();
    assert_eq!(state.total_amount, TOTAL);
    assert_eq!(state.vested_amount, 1_000);
    assert_eq!(state.withdrawable_amount, 1_000);
    assert_eq!(state.unvested_amount, 0);
    assert!(state.funded);
    assert!(!state.cancelled);
}

#[test]
fn partial_withdraw_then_rest() {
    let (f, stream, token) = setup();
    stream.fund();
    assert_eq!(token.balance(&f.stream), TOTAL);
    assert_eq!(token.balance(&f.client), 0);

    // 30s in: 300 vested, freelancer pulls it mid-stream.
    f.env.ledger().set_timestamp(START + 30);
    assert_eq!(stream.withdraw(), 300);
    assert_eq!(token.balance(&f.freelancer), 300);
    assert_eq!(token.balance(&f.stream), 700);

    // 60s in: 600 vested total, only the new 300 is withdrawable.
    f.env.ledger().set_timestamp(START + 60);
    assert_eq!(stream.get_state().withdrawable_amount, 300);
    assert_eq!(stream.withdraw(), 300);
    assert_eq!(token.balance(&f.freelancer), 600);

    // After end: the remaining 400, then the contract is empty.
    f.env.ledger().set_timestamp(END + 5);
    assert_eq!(stream.withdraw(), 400);
    assert_eq!(token.balance(&f.freelancer), TOTAL);
    assert_eq!(token.balance(&f.stream), 0);
    assert_eq!(stream.get_state().withdrawn_amount, TOTAL);
}

#[test]
fn double_withdraw_rejected() {
    let (f, stream, token) = setup();
    stream.fund();
    f.env.ledger().set_timestamp(START + 40);
    assert_eq!(stream.withdraw(), 400);
    // Same second again: nothing new vested, must revert, not double-pay.
    assert_eq!(
        stream.try_withdraw(),
        Err(Ok(Error::NothingToWithdraw))
    );
    assert_eq!(token.balance(&f.freelancer), 400);
    // Before start / at start nothing can be taken either.
    let (f2, stream2, _t2) = setup();
    stream2.fund();
    assert_eq!(
        stream2.try_withdraw(),
        Err(Ok(Error::NothingToWithdraw))
    );
    drop(f2);
}

#[test]
fn cancel_split_vested_stays_unvested_refunded() {
    let (f, stream, token) = setup();
    stream.fund();

    // Freelancer already pulled 200 at t+20.
    f.env.ledger().set_timestamp(START + 20);
    assert_eq!(stream.withdraw(), 200);

    // Client cancels at t+50: 500 vested, 500 unvested refunded.
    f.env.ledger().set_timestamp(START + 50);
    assert_eq!(stream.cancel(), 500);
    assert_eq!(token.balance(&f.client), 500);
    // Vested-but-unwithdrawn 300 stays in the contract for the freelancer.
    assert_eq!(token.balance(&f.stream), 300);

    let state = stream.get_state();
    assert!(state.cancelled);
    assert_eq!(state.frozen_vested, 500);
    assert_eq!(state.refunded_amount, 500);
    assert_eq!(state.withdrawable_amount, 300);
    assert_eq!(state.unvested_amount, 0);

    // Time passing after cancel vests nothing more.
    f.env.ledger().set_timestamp(END + 10_000);
    assert_eq!(stream.vested_amount(), 500);
    // Freelancer can still collect the frozen vested remainder, once.
    assert_eq!(stream.withdraw(), 300);
    assert_eq!(token.balance(&f.freelancer), 500);
    assert_eq!(token.balance(&f.stream), 0);
    assert_eq!(
        stream.try_withdraw(),
        Err(Ok(Error::NothingToWithdraw))
    );
    // And cancel cannot run twice.
    assert_eq!(stream.try_cancel(), Err(Ok(Error::AlreadyCancelled)));
}

#[test]
fn cancel_before_start_refunds_everything() {
    let (f, stream, token) = setup();
    stream.fund();
    // Still at START: nothing vested, full refund, freelancer gets 0.
    assert_eq!(stream.cancel(), TOTAL);
    assert_eq!(token.balance(&f.client), TOTAL);
    assert_eq!(token.balance(&f.stream), 0);
    f.env.ledger().set_timestamp(END + 1);
    assert_eq!(
        stream.try_withdraw(),
        Err(Ok(Error::NothingToWithdraw))
    );
}

#[test]
fn guards_not_funded_double_fund_cancel_after_end() {
    let (f, stream, _token) = setup();
    assert_eq!(stream.try_withdraw(), Err(Ok(Error::NotFunded)));
    assert_eq!(stream.try_cancel(), Err(Ok(Error::NotFunded)));
    stream.fund();
    assert_eq!(stream.try_fund(), Err(Ok(Error::AlreadyFunded)));
    // Fully vested: cancel has nothing to refund and is rejected;
    // the freelancer simply withdraws everything.
    f.env.ledger().set_timestamp(END);
    assert_eq!(stream.try_cancel(), Err(Ok(Error::StreamAlreadyEnded)));
    assert_eq!(stream.withdraw(), TOTAL);
}

#[test]
fn initialize_validation() {
    let env = Env::default();
    env.mock_all_auths();
    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let token_id = Address::generate(&env);

    let stream = env.register(VaultWorkStreaming, ());
    let c = VaultWorkStreamingClient::new(&env, &stream);
    // Same party both sides.
    assert_eq!(
        c.try_initialize(&client, &client, &token_id, &100, &START, &END),
        Err(Ok(Error::PartiesNotDistinct))
    );
    // Non-positive total.
    assert_eq!(
        c.try_initialize(&client, &freelancer, &token_id, &0, &START, &END),
        Err(Ok(Error::InvalidAmount))
    );
    // Empty / backwards window.
    assert_eq!(
        c.try_initialize(&client, &freelancer, &token_id, &100, &END, &END),
        Err(Ok(Error::InvalidWindow))
    );
    assert_eq!(
        c.try_initialize(&client, &freelancer, &token_id, &100, &END, &START),
        Err(Ok(Error::InvalidWindow))
    );
    // Happy path, then re-initialize is rejected.
    c.initialize(&client, &freelancer, &token_id, &100, &START, &END);
    assert_eq!(
        c.try_initialize(&client, &freelancer, &token_id, &100, &START, &END),
        Err(Ok(Error::AlreadyInitialized))
    );
}


#[test]
fn hardening_token_window_and_huge_total() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let token_id = Address::generate(&env);
    let stream = env.register(VaultWorkStreaming, ());
    let c = VaultWorkStreamingClient::new(&env, &stream);
    // Token must not be a party.
    assert_eq!(
        c.try_initialize(&client, &freelancer, &client, &100, &START, &END),
        Err(Ok(Error::InvalidToken))
    );
    // Already-ended window rejected (would vest 100% on funding).
    assert_eq!(
        c.try_initialize(&client, &freelancer, &token_id, &100, &0, &START),
        Err(Ok(Error::InvalidWindow))
    );
    // Huge total: vesting math must not overflow-panic.
    let huge: i128 = i128::MAX / 2;
    c.initialize(&client, &freelancer, &token_id, &huge, &START, &END);
    env.ledger().set_timestamp(START + 50);
    assert_eq!(c.vested_amount(), huge / 2);
    c.bump_ttl(); // permissionless, must not revert
}
