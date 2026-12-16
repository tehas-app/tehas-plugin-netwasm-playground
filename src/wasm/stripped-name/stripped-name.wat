;; The accepted compute, built the wrong way on purpose: wat2wasm without
;; --debug-names leaves out the name section, and the audit's first layer
;; refuses a stripped module (spec v2 part 1.1, Audit 1: "A module must keep
;; its name section, and a stripped module is refused").
(module
  (memory (export "memory") 1)
  (func (export "id") (param i32) (result i32) (local.get 0))
)
