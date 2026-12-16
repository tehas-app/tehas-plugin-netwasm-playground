;; The refused shape that looks like WASI: a wasi_snapshot_preview1 import
;; that leaves the null WASI preview 1 set (spec v2 part 1.1): file access
;; (path_open) and sockets (sock_recv) are not part of the null set, which
;; has no preopened directories and no sockets. Refused at vetting.
(module
  (import "wasi_snapshot_preview1" "path_open"
    (func $path_open (param i32 i32 i32 i32 i32 i64 i64 i32) (result i32)))
  (import "wasi_snapshot_preview1" "sock_recv"
    (func $sock_recv (param i32 i32 i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (func (export "open_anything") (result i32)
    (call $path_open (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0) (i64.const 0) (i64.const 0) (i32.const 1)))
  (func (export "recv_anything") (result i32)
    (call $sock_recv (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 1)))
)
