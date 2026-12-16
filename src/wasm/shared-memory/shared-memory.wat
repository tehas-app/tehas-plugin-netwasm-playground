;; The refused shape with shared memory (spec v2 part 1.1, Limits: "Threads,
;; shared memory and memory64 are refused"). Built with wat2wasm
;; --enable-threads; the operator would refuse it at vetting.
(module
  (import "env" "memory" (memory $m 1 1 shared))
  (func (export "read0") (result i32)
    (i32.load offset=0 (i32.const 0)))
)
