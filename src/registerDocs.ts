/**
 * Hover text for registers. Edit this file by hand to add or change explanations.
 *
 * - Keys in `registerDocs` are lowercase; lookups ignore case, so EAX and eax both match.
 * - `summary` and `details` are Markdown: `code`, **bold** and [links](https://...) work.
 * - For numbered families (xmm0–xmm31, r8–r15 ...) add an entry to `registerPatterns`
 *   instead of writing out every register. Exact entries in `registerDocs` win over patterns.
 */

export interface RegisterDoc {
    /** Shown next to the name, e.g. "64-bit general purpose". */
    size?: string;
    /** One-line explanation. */
    summary: string;
    /** Optional longer notes, shown under the summary. */
    details?: string;
}

export const registerDocs: Record<string, RegisterDoc> = {
    // ── Accumulator family ──────────────────────────────────────────────
    rax: {
        size: '64-bit general purpose',
        summary: 'Accumulator. Holds the return value in both the Windows x64 and System V calling conventions.',
        details: 'Implicit operand of `mul`, `div`, `cpuid` and others (with `rdx`). Holds the system call number for Linux `syscall`.',
    },
    eax: {
        size: '32-bit, low half of rax',
        summary: 'Return value register in 32-bit `stdcall` and `cdecl` code.',
        details: 'In 64-bit mode, writing `eax` **zero-extends** into the upper 32 bits of `rax`.',
    },
    ax: {
        size: '16-bit, low part of eax',
        summary: 'Low 16 bits of the accumulator.',
        details: 'Writing `ax` leaves the upper bits of `eax`/`rax` unchanged.',
    },
    al: {
        size: '8-bit, low byte of ax',
        summary: 'Byte accumulator, used implicitly by `stosb`, `scasb`, `lodsb`, `xlatb` and byte `in`/`out`.',
    },
    ah: {
        size: '8-bit, bits 8-15 of ax',
        summary: 'High byte of `ax`.',
        details: 'Cannot be encoded in an instruction that needs a REX prefix (for example one that also uses `sil`, `dil` or `r8b`).',
    },

    // ── Counter family ──────────────────────────────────────────────────
    rcx: {
        size: '64-bit general purpose',
        summary: 'Counter. First integer argument in Windows x64; fourth in System V (Linux).',
        details: '`syscall` overwrites `rcx` with the return address.',
    },
    ecx: {
        size: '32-bit, low half of rcx',
        summary: 'Counter used by `loop` and by `rep` prefixes in 32-bit code. `this` pointer in `thiscall`.',
    },
    cx: { size: '16-bit', summary: 'Counter used by `loop` and `rep` in 16-bit code.' },
    cl: { size: '8-bit', summary: 'The only register that can hold a variable shift count (`shl eax, cl`).' },

    // ── Stack and instruction pointers ──────────────────────────────────
    rsp: {
        size: '64-bit',
        summary: 'Stack pointer. Points at the top of the stack; `push` decrements it, `pop` increments it.',
        details: 'Windows x64: keep it 16-byte aligned at each `call`, and reserve 32 bytes of shadow space for the callee.',
    },
    esp: { size: '32-bit', summary: 'Stack pointer in 32-bit code.' },
    rip: {
        size: '64-bit',
        summary: 'Instruction pointer: the address of the next instruction. Usable only for RIP-relative addressing.',
    },

    // ── Segment registers ───────────────────────────────────────────────
    cs: { size: '16-bit segment', summary: 'Code segment. Cannot be loaded with `mov`; changed by far jumps, calls and returns.' },
    es: { size: '16 bit segment???', summary: 'Marks the bottom of the extra segment. Used by string destination operations.'},
    fs: {
        size: '16-bit segment',
        summary: 'Extra segment used for thread data: the TEB in 32-bit Windows, thread-local storage on Linux x86-64.',
    },
    gs: { size: '16-bit segment', summary: 'Extra segment; points at the TEB in 64-bit Windows.' },

    // ── Control registers ───────────────────────────────────────────────
    cr0: {
        size: 'control register',
        summary: 'System control flags. Bit 0 (PE) enables protected mode; bit 31 (PG) enables paging.',
        details: 'Only accessible at privilege level 0.',
    },
};

export interface RegisterPattern {
    pattern: RegExp;
    /** Receives the regex match, so text can mention the register's number. */
    doc: (match: RegExpExecArray) => RegisterDoc;
}

export const registerPatterns: RegisterPattern[] = [
    {
        pattern: /^r(8|9|1[0-5])$/i,
        doc: (m) => ({
            size: '64-bit general purpose',
            summary: `Extra register r${m[1]}, available only in 64-bit mode.`,
            details:
                m[1] === '8' || m[1] === '9'
                ? `Windows x64: argument ${m[1] === '8' ? 3 : 4}. System V: argument ${m[1] === '8' ? 5 : 6}.`
                : undefined,
        }),
    },
    {
        pattern: /^r(8|9|1[0-5])([bwdl])$/i,
        doc: (m) => {
            const part: Record<string, string> = { b: 'low 8 bits', l: 'low 8 bits', w: 'low 16 bits', d: 'low 32 bits' };
            return { size: part[m[2].toLowerCase()], summary: `Part of \`r${m[1]}\`.` };
        },
    },
    {
        pattern: /^xmm([0-9]|[12][0-9]|3[01])$/i,
        doc: (m) => ({
            size: '128-bit SSE',
            summary: 'Holds packed or scalar floats and integers.',
            details: Number(m[1]) <= 3 ? 'Windows x64 passes the first four floating-point arguments in xmm0–xmm3.' : undefined,
        }),
    },
    { pattern: /^ymm([0-9]|[12][0-9]|3[01])$/i, doc: () => ({ size: '256-bit AVX', summary: 'Lower half is the matching xmm register.' }) },
    { pattern: /^zmm([0-9]|[12][0-9]|3[01])$/i, doc: () => ({ size: '512-bit AVX-512', summary: 'Lower half is the matching ymm register.' }) },
    {
        pattern: /^st([0-7])?$/i,
        doc: (m) => ({ size: '80-bit x87', summary: `FPU register stack, position ${m[1] ?? 0} from the top (\`st\` = \`st0\`).` }),
    },
    {
        pattern: /^mm([0-7])$/i,
        doc: () => ({ size: '64-bit MMX', summary: 'Shares storage with the x87 registers; run `emms` before using x87 again.' }),
    },
    { pattern: /^k([0-7])$/i, doc: () => ({ size: 'AVX-512 opmask', summary: 'Mask register. `k0` cannot be used as a write mask.' }) },
];

export function lookupRegister(name: string): RegisterDoc | undefined {
    const exact = registerDocs[name.toLowerCase()];
    if (exact) {
        return exact;
    }
    for (const { pattern, doc } of registerPatterns) {
        const match = pattern.exec(name);
        if (match) {
            return doc(match);
        }
    }
    return undefined;
}
