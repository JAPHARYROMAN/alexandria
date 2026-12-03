// Fault-injection worker (M04-T03 tests): allocates until the heap cap stops it.
const hoard: unknown[] = [];
for (;;) hoard.push(new Array(1_000_000).fill({ x: hoard.length }));
