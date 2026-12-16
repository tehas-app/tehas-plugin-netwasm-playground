//! The playground module: pure compute for the complex-wasm corpus (spec v2
//! part 1.1). No imports, scalar arguments, no I/O: its whole effect is what
//! it returns (spec 1.1, audit layer 3). It keeps no state: every answer is
//! a function of its numbers, and the host reads nothing back from it. The
//! one `unsafe` read walks the arena the host itself copied in, bounded by
//! the length the host chose; it is the reason the audit's layer-2 rebuild
//! step exists.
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

/// The CRC-32 (IEEE 802.3, the hash the `hashing` fixture computes in C#) of
/// `len` bytes of a xorshift32 stream started at `seed`: a real crc32 inner
/// loop over bytes the host never sends, so the hot loop runs while every
/// argument stays a scalar.
#[unsafe(no_mangle)]
pub extern "C" fn crc32(len: u32, seed: u32) -> u32 {
    let mut crc = !0u32;
    let mut state = if seed == 0 { 0x9e37_79b9 } else { seed };
    let mut i = 0u32;
    while i < len {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        let mut byte = (state >> 24) as u8;
        let mut bit = 0;
        while bit < 8 {
            let mix = (crc ^ u32::from(byte)) & 1;
            crc >>= 1;
            crc ^= if mix != 0 { 0xedb8_8320 } else { 0 };
            byte >>= 1;
            bit += 1;
        }
        i += 1;
    }
    !crc
}

/// The CRC-32 (IEEE 802.3) of the `len` bytes at `offset` in this module's
/// own linear memory. The host copies bytes in with `copyIn` and asks for
/// nothing back but the number, so the module still imports nothing and its
/// memory is a scratch space the host owns, not a channel out.
#[unsafe(no_mangle)]
pub extern "C" fn crc32_of(offset: u32, len: u32) -> u32 {
    let mut crc = !0u32;
    let mut i = 0u32;
    while i < len {
        // copyIn writes at the linear address the host names; this reads
        // exactly those bytes. The host bounds the copy; the loop only
        // reads what it gave.
        let mut byte = unsafe { *(((offset + i) as usize) as *const u8) };
        let mut bit = 0;
        while bit < 8 {
            let mix = (crc ^ u32::from(byte)) & 1;
            crc >>= 1;
            crc ^= if mix != 0 { 0xedb8_8320 } else { 0 };
            byte >>= 1;
            bit += 1;
        }
        i += 1;
    }
    !crc
}

/// The module's own writable arena the host copies bytes into. A `static`
/// keeps the data section (and with it the exported memory) alive.
#[used]
#[unsafe(no_mangle)]
pub static mut HEAP: [u8; 65536] = [0; 65536];
