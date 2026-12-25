//! Unique wireframe indices for a triangle list. No allocator or runtime.
#![no_std]
use core::arch::wasm32::*;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { unreachable() }

// A stable pass over one byte of each key, least significant first.
unsafe fn radix(src: *const u32, dst: *mut u32, count: usize, shift: u32) {
    let mut offsets = [0usize; 256];
    let digit = |key: u32| ((key >> shift) & 255) as usize;
    for i in 0..count {
        offsets[digit(*src.add(i))] += 1;
    }
    let mut sum = 0;
    for slot in &mut offsets {
        let n = *slot;
        *slot = sum;
        sum += n;
    }
    for i in 0..count {
        let key = *src.add(i);
        let slot = &mut offsets[digit(key)];
        *dst.add(*slot) = key;
        *slot += 1;
    }
}

// The caller reserves two arrays of count + 2 u32s at the heap base.
// Input is count u16 indices, padded to a multiple of six by repeating the
// last triangle. Output overwrites it with sorted pairs of u16 indices.
#[no_mangle]
pub unsafe extern "C" fn edges(base: *mut u32, count: usize) -> usize {
    let tmp = base.add(count + 2);
    for i in (0..count).step_by(6) {
        // ABC DEF → AB BC CA DE EF FD. Ignore the final two lanes.
        let a = v128_load(base.cast::<u16>().add(i).cast());
        let b = i16x8_shuffle::<1, 2, 0, 4, 5, 3, 6, 7>(a, a);
        let lo = u16x8_min(a, b);
        let hi = u16x8_max(a, b);
        v128_store(tmp.add(i).cast(), i16x8_shuffle::<0, 8, 1, 9, 2, 10, 3, 11>(hi, lo));
        v128_store(tmp.add(i+4).cast(), i16x8_shuffle::<4, 12, 5, 13, 6, 14, 7, 15>(hi, lo));
    }
    radix(tmp, base, count, 0);
    radix(base, tmp, count, 8);
    radix(tmp, base, count, 16);
    radix(base, tmp, count, 24);
    let mut n = 0;
    for i in 0..count {
        let key = *tmp.add(i);
        if i == 0 || key != *tmp.add(i - 1) {
            *base.add(n) = key.rotate_left(16);
            n += 1;
        }
    }
    n * 2
}
