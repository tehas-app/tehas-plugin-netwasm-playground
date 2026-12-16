// The hello view's entry: one custom element. Until it mounts, the server
// HTML in index.html stands, and says the view did not load.
import { define } from "./element.js";
import { mount } from "./hello.render.js";

define("plugin-example", mount);
