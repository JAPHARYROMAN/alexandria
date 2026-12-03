// Fault-injection worker (M04-T03 tests): writes output without end.
const chunk = "x".repeat(1024 * 1024);
const write = () => {
  while (process.stdout.write(chunk));
  process.stdout.once("drain", write);
};
write();
