// Fault-injection worker (M04-T03 tests): an uncaught exception, as a parser bug would raise.
throw new Error("parser bug (simulated)");
