//! The score module: a 32-bit score of a note, from its length and a seed,
//! as a plugin's WebAssembly route shows it (spec v2 part 1.1). Pure
//! compute with scalars only: it imports nothing, takes no bytes, and holds
//! no `unsafe` code. Numbers pass the operator as they are.
#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

/// The score of a text of `len` characters whose seed is `seed`: the two
/// mixed with MurmurHash3's finaliser.
// Exporting a symbol by name needs this attribute; there is no unsafe code.
#[unsafe(no_mangle)]
pub extern "C" fn score(len: u32, seed: u32) -> u32 {
    let mut h = seed ^ len.wrapping_mul(0x9e37_79b9);
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}
