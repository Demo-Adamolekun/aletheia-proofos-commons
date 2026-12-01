#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Aletheia ProofOS v19 — RFC 9162-style signed Merkle transparency log (Python mirror).

Independent re-implementation of core/merkle-log.js (same leaf/node domain
separation, same inclusion-proof audit path, same consistency-proof node set
serialized as explicit (start, size, hash) blocks). Standard library only.
"""
from __future__ import annotations

import hashlib


def _sha256(data: bytes) -> bytes:
    return hashlib.sha256(data).digest()


def leaf_hash(leaf: bytes) -> bytes:
    return _sha256(b"\x00" + leaf)


def _node_hash(left: bytes, right: bytes) -> bytes:
    return _sha256(b"\x01" + left + right)


def merkle_root(leaves) -> bytes:
    if not leaves:
        return _sha256(b"")
    level = [leaf_hash(l) for l in leaves]
    while len(level) > 1:
        nxt = []
        for i in range(0, len(level), 2):
            nxt.append(level[i] if i + 1 == len(level) else _node_hash(level[i], level[i + 1]))
        level = nxt
    return level[0]


def _largest_power_of_two_less_than(n: int) -> int:
    k = 1
    while k * 2 < n:
        k *= 2
    return k


def _subtree_hash(hashes) -> bytes:
    level = list(hashes)
    while len(level) > 1:
        nxt = []
        for i in range(0, len(level), 2):
            nxt.append(level[i] if i + 1 == len(level) else _node_hash(level[i], level[i + 1]))
        level = nxt
    return level[0]


def inclusion_proof(leaves, index: int, tree_size: int):
    if index < 0 or index >= tree_size or tree_size > len(leaves):
        raise ValueError("inclusion proof: index out of range")
    leaf_hashes = [leaf_hash(l) for l in leaves[:tree_size]]
    path = []

    def audit(hashes, idx):
        n = len(hashes)
        if n == 1:
            return
        k = _largest_power_of_two_less_than(n)
        if idx < k:
            audit(hashes[:k], idx)
            path.append(_subtree_hash(hashes[k:]))
        else:
            audit(hashes[k:], idx - k)
            path.append(_subtree_hash(hashes[:k]))

    audit(leaf_hashes, index)
    return path


def verify_inclusion(leaf: bytes, index: int, tree_size: int, proof, expected_root: bytes) -> bool:
    if index < 0 or index >= tree_size:
        return False
    fn, sn = index, tree_size - 1
    r = leaf_hash(leaf)
    for p in proof:
        if sn == 0:
            return False
        if fn % 2 == 1 or fn == sn:
            r = _node_hash(p, r)
            while fn % 2 == 0 and fn != 0:
                fn //= 2
                sn //= 2
        else:
            r = _node_hash(r, p)
        fn //= 2
        sn //= 2
    return sn == 0 and r == expected_root


def fold_blocks(blocks):
    """blocks: list of (hash, size). Stack-merge equal sizes, then right-fold."""
    if not blocks:
        return _sha256(b"")
    stack = []
    for h, s in blocks:
        stack.append((h, s))
        while len(stack) >= 2 and stack[-1][1] == stack[-2][1]:
            r = stack.pop()
            l = stack.pop()
            stack.append((_node_hash(l[0], r[0]), l[1] * 2))
    acc = stack[-1][0]
    for h, _s in reversed(stack[:-1]):
        acc = _node_hash(h, acc)
    return acc


def decompose_range(start: int, end: int):
    blocks = []
    s = start
    while s < end:
        size = 1
        while size * 2 <= end - s and s % (size * 2) == 0:
            size *= 2
        blocks.append((s, size))
        s += size
    return blocks


def subtree_root(leaves, start: int, size: int) -> bytes:
    if size == 1:
        return leaf_hash(leaves[start])
    return merkle_root(leaves[start:start + size])


def consistency_proof(leaves, first: int, second: int):
    if first < 1 or first >= second or second > len(leaves):
        raise ValueError("consistency proof: invalid sizes")
    blocks = decompose_range(0, first) + decompose_range(first, second)
    nodes = [{"start": s, "size": sz, "hash": subtree_root(leaves, s, sz).hex()} for s, sz in blocks]
    return {"first": first, "second": second, "nodes": nodes}


def verify_consistency(proof, first_root: bytes, second_root: bytes) -> bool:
    try:
        first, second, nodes = proof["first"], proof["second"], proof["nodes"]
        if not (isinstance(first, int) and isinstance(second, int)) or first < 1 or first >= second:
            return False
        if not isinstance(nodes, list) or not nodes:
            return False
        expect, boundary = 0, -1
        for i, n in enumerate(nodes):
            if n["start"] != expect or not isinstance(n["size"], int) or n["size"] < 1 or (n["size"] & (n["size"] - 1)) != 0:
                return False
            h = n["hash"]
            if not isinstance(h, str) or len(h) != 64:
                return False
            bytes.fromhex(h)
            expect += n["size"]
            if expect == first:
                boundary = i + 1
        if expect != second or boundary < 1:
            return False
        blocks = [(bytes.fromhex(n["hash"]), n["size"]) for n in nodes]
        return fold_blocks(blocks[:boundary]) == first_root and fold_blocks(blocks) == second_root
    except Exception:
        return False
