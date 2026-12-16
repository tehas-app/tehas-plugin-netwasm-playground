;; The accepted hand-authored shape: the only import is env.abort, the
;; AssemblyScript abort that traps (spec v2 part 1.1, "Imports: pure compute
;; only"). Built with wat2wasm --debug-names so its name section is kept.
(module
  (import "env" "abort" (func $abort (param i32 i32 i32 i32)))
  (memory (export "memory") 1)
  (func (export "fib") (param $n i32) (result i32)
    (local $a i32) (local $b i32) (local $t i32) (local $i i32)
    (local.set $a (i32.const 0))
    (local.set $b (i32.const 1))
    (local.set $i (i32.const 0))
    (block $done
      (loop $go
        (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
        (local.set $t (i32.add (local.get $a) (local.get $b)))
        (local.set $a (local.get $b))
        (local.set $b (local.get $t))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $go)
      )
    )
    (local.get $a)
  )
  (func (export "fail") (param $code i32) (result i32)
    ;; env.abort traps: a pure compute module has no way to return from it.
    (call $abort (local.get $code) (i32.const 0) (i32.const 0) (i32.const 0))
    (i32.const 1)
  )
)
