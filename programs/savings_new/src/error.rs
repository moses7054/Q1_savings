use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Withdraw time is not in future or exceeds 10 years")]
    InvalidWithdrawTime,

    #[msg("Withdraw time restriction is not over!")]
    InvalidWithdraw,

    #[msg("Withdraw amount is too high!")]
    InvalidWithdrawAmount,
}
