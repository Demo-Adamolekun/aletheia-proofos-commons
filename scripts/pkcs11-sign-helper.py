#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Single-shot PKCS#11 Ed25519 signing helper (standard library only).

Invoked as a short-lived subprocess by the PKCS#11 CLI provider
(src/server/crypto/pkcs11-cli-provider.ts) for exactly one signature:

    python3 scripts/pkcs11-sign-helper.py --module <lib> --slot <n> \
        --pin <pin> --label <label> [--id <hex>] \
        --input-file <path> --output-file <path>

Why this exists: `pkcs11-tool --sign --mechanism EDDSA` feeds its input
to the token in chunks via C_SignUpdate. Ed25519 is a single-shot
mechanism, so SoftHSM2 aborts the operation (CKR_OPERATION_NOT_INITIALIZED)
for any input larger than the tool's 1024-byte chunk (measured: 1024
bytes succeeds, 1025 bytes fails). This helper performs one C_Sign call
with the whole message, which is the only correct shape for Ed25519.

Isolation: the helper is a fresh process per signature and talks to the
token only through ctypes against the PKCS#11 C API, so a crash in the
native library cannot take down the calling (key service) process, and
no state is shared between signatures. It uses no third-party packages.

Failure contract: any CKR other than CKR_OK (0), any usage error, or any
I/O error exits non-zero with the failing function name and CKR code on
stderr. On success exactly the signature bytes are written to the
output file (64 bytes for Ed25519) and the exit code is 0.
"""

import argparse
import ctypes
import sys

CKR_OK = 0

# PKCS#11 constants (Cryptoki v2.40 / v3.x values used here).
CKF_RW_SESSION = 0x00000002
CKF_SERIAL_SESSION = 0x00000004
CKU_USER = 1
CKO_PRIVATE_KEY = 3
CKA_CLASS = 0x00000000
CKA_LABEL = 0x00000003
CKA_ID = 0x00000102
# CKM_EDDSA as assigned by PKCS#11 v3.0 and reported by SoftHSM2's
# C_GetMechanismInfo (key sizes 256-456, sign+verify). NOTE: 0x00001050
# is CKM_ECDH1_DERIVE, not EDDSA — C_SignInit with 0x1050 against
# SoftHSM2 fails with CKR_MECHANISM_INVALID (0x70), measured during
# development; 0x1057 signs single-shot correctly (also measured).
CKM_EDDSA = 0x00001057

# 64-bit Cryptoki types: on the supported (64-bit Linux) platform
# CK_ULONG / CK_RV / handles / slot ids are C unsigned long (8 bytes).
CK_ULONG = ctypes.c_ulong
CK_RV = ctypes.c_ulong
CK_BYTE = ctypes.c_ubyte
CK_OBJECT_HANDLE = ctypes.c_ulong
CK_SESSION_HANDLE = ctypes.c_ulong


class CK_ATTRIBUTE(ctypes.Structure):
    _fields_ = [
        ("type", CK_ULONG),
        ("pValue", ctypes.c_void_p),
        ("ulValueLen", CK_ULONG),
    ]


class CK_MECHANISM(ctypes.Structure):
    _fields_ = [
        ("mechanism", CK_ULONG),
        ("pParameter", ctypes.c_void_p),
        ("ulParameterLen", CK_ULONG),
    ]


def fail(function_name, rv):
    """Print the failing Cryptoki function and CKR code, then exit 1."""
    print(
        "pkcs11-sign-helper: %s failed: CKR=0x%08x (%d)" % (function_name, rv, rv),
        file=sys.stderr,
    )
    sys.exit(1)


def check(function_name, rv):
    if rv != CKR_OK:
        fail(function_name, rv)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Single-shot PKCS#11 Ed25519 (CKM_EDDSA) signing helper.")
    parser.add_argument("--module", required=True, help="path to the PKCS#11 library (.so)")
    parser.add_argument("--slot", required=True, type=int, help="token slot id")
    parser.add_argument("--pin", required=True, help="user PIN for the token")
    parser.add_argument("--label", required=True, help="CKA_LABEL of the private key object")
    parser.add_argument("--id", default=None, help="CKA_ID of the key object, hex encoded (optional)")
    parser.add_argument("--input-file", required=True, help="file containing the message to sign")
    parser.add_argument("--output-file", required=True, help="file the raw signature bytes are written to")
    args = parser.parse_args(argv)

    try:
        with open(args.input_file, "rb") as handle:
            message = handle.read()
    except OSError as exc:
        print("pkcs11-sign-helper: cannot read input file: %s" % exc, file=sys.stderr)
        return 1

    try:
        lib = ctypes.CDLL(args.module)
    except OSError as exc:
        print("pkcs11-sign-helper: cannot load PKCS#11 module %s: %s" % (args.module, exc), file=sys.stderr)
        return 1

    # Pin the exact signatures we rely on so 64-bit handles/lengths are
    # never truncated through ctypes' default int conversions.
    lib.C_Initialize.restype = CK_RV
    lib.C_Initialize.argtypes = [ctypes.c_void_p]
    lib.C_Finalize.restype = CK_RV
    lib.C_Finalize.argtypes = [ctypes.c_void_p]
    lib.C_OpenSession.restype = CK_RV
    lib.C_OpenSession.argtypes = [CK_ULONG, CK_ULONG, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(CK_SESSION_HANDLE)]
    lib.C_CloseSession.restype = CK_RV
    lib.C_CloseSession.argtypes = [CK_SESSION_HANDLE]
    lib.C_Login.restype = CK_RV
    lib.C_Login.argtypes = [CK_SESSION_HANDLE, CK_ULONG, ctypes.c_char_p, CK_ULONG]
    lib.C_Logout.restype = CK_RV
    lib.C_Logout.argtypes = [CK_SESSION_HANDLE]
    lib.C_FindObjectsInit.restype = CK_RV
    lib.C_FindObjectsInit.argtypes = [CK_SESSION_HANDLE, ctypes.POINTER(CK_ATTRIBUTE), CK_ULONG]
    lib.C_FindObjects.restype = CK_RV
    lib.C_FindObjects.argtypes = [CK_SESSION_HANDLE, ctypes.POINTER(CK_OBJECT_HANDLE), CK_ULONG, ctypes.POINTER(CK_ULONG)]
    lib.C_FindObjectsFinal.restype = CK_RV
    lib.C_FindObjectsFinal.argtypes = [CK_SESSION_HANDLE]
    lib.C_SignInit.restype = CK_RV
    lib.C_SignInit.argtypes = [CK_SESSION_HANDLE, ctypes.POINTER(CK_MECHANISM), CK_OBJECT_HANDLE]
    lib.C_Sign.restype = CK_RV
    lib.C_Sign.argtypes = [CK_SESSION_HANDLE, ctypes.c_char_p, CK_ULONG, ctypes.c_void_p, ctypes.POINTER(CK_ULONG)]

    session = CK_SESSION_HANDLE(0)
    initialized = False
    logged_in = False
    session_open = False
    try:
        check("C_Initialize", lib.C_Initialize(None))
        initialized = True

        check(
            "C_OpenSession",
            lib.C_OpenSession(
                CK_ULONG(args.slot),
                CK_ULONG(CKF_SERIAL_SESSION | CKF_RW_SESSION),
                None,
                None,
                ctypes.byref(session),
            ),
        )
        session_open = True

        pin_bytes = args.pin.encode("utf-8")
        check("C_Login", lib.C_Login(session, CK_ULONG(CKU_USER), pin_bytes, CK_ULONG(len(pin_bytes))))
        logged_in = True

        # Find the private-key object by CKA_CLASS + CKA_LABEL (+ CKA_ID
        # when given). The backing buffers must stay alive until
        # C_FindObjectsInit has copied the template, so they are kept in
        # local variables for the whole search.
        class_value = CK_ULONG(CKO_PRIVATE_KEY)
        label_bytes = args.label.encode("utf-8")
        label_buffer = ctypes.create_string_buffer(label_bytes, len(label_bytes))
        attributes = [
            CK_ATTRIBUTE(CK_ULONG(CKA_CLASS), ctypes.cast(ctypes.byref(class_value), ctypes.c_void_p), CK_ULONG(ctypes.sizeof(class_value))),
            CK_ATTRIBUTE(CK_ULONG(CKA_LABEL), ctypes.cast(label_buffer, ctypes.c_void_p), CK_ULONG(len(label_bytes))),
        ]
        id_buffer = None
        if args.id:
            try:
                id_bytes = bytes.fromhex(args.id)
            except ValueError:
                print("pkcs11-sign-helper: --id is not valid hex: %r" % args.id, file=sys.stderr)
                return 1
            id_buffer = ctypes.create_string_buffer(id_bytes, len(id_bytes))
            attributes.append(
                CK_ATTRIBUTE(CK_ULONG(CKA_ID), ctypes.cast(id_buffer, ctypes.c_void_p), CK_ULONG(len(id_bytes)))
            )
        template = (CK_ATTRIBUTE * len(attributes))(*attributes)
        check("C_FindObjectsInit", lib.C_FindObjectsInit(session, template, CK_ULONG(len(attributes))))
        try:
            found_handle = CK_OBJECT_HANDLE(0)
            found_count = CK_ULONG(0)
            check(
                "C_FindObjects",
                lib.C_FindObjects(session, ctypes.byref(found_handle), CK_ULONG(1), ctypes.byref(found_count)),
            )
        finally:
            check("C_FindObjectsFinal", lib.C_FindObjectsFinal(session))
        if found_count.value != 1:
            print(
                "pkcs11-sign-helper: private key object not found for label %r (found %d)" % (args.label, found_count.value),
                file=sys.stderr,
            )
            return 1

        # CKM_EDDSA with no mechanism parameter = pure Ed25519.
        mechanism = CK_MECHANISM(CK_ULONG(CKM_EDDSA), None, CK_ULONG(0))
        check("C_SignInit", lib.C_SignInit(session, ctypes.byref(mechanism), found_handle))

        # Single-shot C_Sign, two-call length pattern: first ask for the
        # signature length, then sign into an exactly sized buffer.
        sig_len = CK_ULONG(0)
        check("C_Sign", lib.C_Sign(session, message, CK_ULONG(len(message)), None, ctypes.byref(sig_len)))
        sig_buffer = ctypes.create_string_buffer(sig_len.value)
        check(
            "C_Sign",
            lib.C_Sign(
                session,
                message,
                CK_ULONG(len(message)),
                ctypes.cast(sig_buffer, ctypes.c_void_p),
                ctypes.byref(sig_len),
            ),
        )
        signature = sig_buffer.raw[: sig_len.value]

        try:
            with open(args.output_file, "wb") as handle:
                handle.write(signature)
        except OSError as exc:
            print("pkcs11-sign-helper: cannot write output file: %s" % exc, file=sys.stderr)
            return 1
        return 0
    finally:
        # Best-effort teardown in reverse order; the exit code is already
        # decided by the signing outcome (or by fail()/check() above,
        # whose SystemExit still runs this block).
        if logged_in:
            lib.C_Logout(session)
        if session_open:
            lib.C_CloseSession(session)
        if initialized:
            lib.C_Finalize(None)


if __name__ == "__main__":
    sys.exit(main())
