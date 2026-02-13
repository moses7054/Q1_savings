pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("CzosPisYU4wUY8c3HNDTFy6KmZPd87JVGdVhwaPspVGE");

#[program]
pub mod savings_new {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, withdraw_time: i64) -> Result<()> {
        ctx.accounts.init(&ctx.bumps, withdraw_time)
    }

    pub fn deposit(ctx: Context<Transaction>, amount: u64) -> Result<()> {
        ctx.accounts.deposit(amount)
    }

    pub fn withdraw(ctx: Context<Transaction>, amount: u64) -> Result<()> {
        ctx.accounts.withdraw(amount)
    }

    pub fn close(ctx: Context<Close>) -> Result<()> {
        ctx.accounts.close()
    }
}
