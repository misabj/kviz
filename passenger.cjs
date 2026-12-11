// Entry point for hosting panels that start Node apps with Phusion Passenger (cPanel "Setup Node.js App").
// Passenger loads a plain JS file, so register tsx and then load the TypeScript server.
const { register } = require("tsx/esm/api");

register();
import("./server/index.ts").catch((err) => {
  console.error(err);
  process.exit(1);
});
