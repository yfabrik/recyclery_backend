// Runs before each test file's imports (Jest `setupFiles`), so modules that
// read these at import time see the test values.
process.env.NODE_ENV ??= "test";
process.env.JWT_SECRET ??= "test-secret-key-for-jwt";
process.env.TZ = "Europe/Paris";
