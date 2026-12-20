; Macros and constants that test.asm pulls in with 'include'
BUFFER_SIZE = 256
NEWLINE equ 13,10

macro print msg*, [extra]
{
  common
    mov edx, msg
    call write_string
}

struc POINT x, y
{
  .x dd x
  .y dd y
}

include 'nested.inc'
