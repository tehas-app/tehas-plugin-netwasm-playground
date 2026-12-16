// Puts the stub behind the driver: `tehas` resolves to stub/tehas.ts and the
// driver's identity.js to stub/identity.ts. Loaded with node --import by
// bin/test and bin/sim.
import { register } from "node:module";

register(new URL("./resolve.js", import.meta.url));
