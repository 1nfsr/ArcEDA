"""Minimal, safe S-expression parser for KiCad 6/7/8 `.kicad_sym` files."""

from __future__ import annotations

type SExpr = str | list[SExpr]


def parse_sexpr(text: str) -> list[SExpr]:
    """Parse KiCad S-expression text into nested Python lists of strings."""
    tokens: list[str] = []
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch.isspace():
            i += 1
            continue
        if ch in ("(", ")"):
            tokens.append(ch)
            i += 1
            continue
        if ch == '"':
            i += 1
            buf: list[str] = []
            while i < n and text[i] != '"':
                if text[i] == "\\" and i + 1 < n:
                    i += 1
                    buf.append(text[i])
                else:
                    buf.append(text[i])
                i += 1
            if i >= n:
                raise ValueError("Unterminated string literal in S-expression.")
            i += 1  # consume closing quote
            tokens.append("".join(buf))
            continue
        start = i
        while i < n and not text[i].isspace() and text[i] not in ("(", ")"):
            i += 1
        tokens.append(text[start:i])

    stack: list[list[SExpr]] = [[]]
    for tok in tokens:
        if tok == "(":
            node: list[SExpr] = []
            stack[-1].append(node)
            stack.append(node)
        elif tok == ")":
            if len(stack) == 1:
                raise ValueError("Unexpected ')' in S-expression.")
            stack.pop()
        else:
            stack[-1].append(tok)

    if len(stack) != 1:
        raise ValueError("Unclosed '(' in S-expression.")
    return stack[0]
