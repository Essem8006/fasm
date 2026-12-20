format PE console 4.0
entry start

include 'inc/mymacros.inc'
include 'missing.inc'          ; shows a warning: can't be resolved

macro local_twice op { op
  op }

section '.text' code readable executable

start:
        zero_reg eax            ; macro from nested.inc
        print hello             ; macro from mymacros.inc
        local_twice nop         ; macro from this file
        mov ecx, BUFFER_SIZE    ; constant from mymacros.inc
        cmp eax, 0x1F
        jne @f
        add eax, 1Fh
@@:     mov [buffer + 2], al
        ret

write_string:
        ret

section '.data' data readable writeable

hello   db 'It''s fasm!', NEWLINE, 0
origin  POINT 10, 20            ; struc from mymacros.inc
buffer  rb BUFFER_SIZE
