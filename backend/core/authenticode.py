"""Authenticode verification through WinVerifyTrust, without starting PowerShell.

The certificate chain is checked offline first; only when it is incomplete do
we let Windows fetch missing certificates from the network.
"""
import ctypes as ct
from ctypes import wintypes as wt

_wintrust = ct.WinDLL("wintrust", use_last_error=True)
_crypt32 = ct.WinDLL("crypt32", use_last_error=True)


class _GUID(ct.Structure):
    _fields_ = [("Data1", wt.DWORD), ("Data2", wt.WORD), ("Data3", wt.WORD),
                ("Data4", ct.c_ubyte * 8)]


class _BLOB(ct.Structure):
    _fields_ = [("cbData", wt.DWORD), ("pbData", ct.POINTER(ct.c_ubyte))]


class _ALGORITHM_ID(ct.Structure):
    _fields_ = [("pszObjId", ct.c_char_p), ("Parameters", _BLOB)]


class _WINTRUST_FILE_INFO(ct.Structure):
    _fields_ = [("cbStruct", wt.DWORD), ("pcwszFilePath", wt.LPCWSTR),
                ("hFile", wt.HANDLE), ("pgKnownSubject", ct.c_void_p)]


class _WINTRUST_DATA(ct.Structure):
    _fields_ = [
        ("cbStruct", wt.DWORD),
        ("pPolicyCallbackData", ct.c_void_p),
        ("pSIPClientData", ct.c_void_p),
        ("dwUIChoice", wt.DWORD),
        ("fdwRevocationChecks", wt.DWORD),
        ("dwUnionChoice", wt.DWORD),
        ("pFile", ct.POINTER(_WINTRUST_FILE_INFO)),
        ("dwStateAction", wt.DWORD),
        ("hWVTStateData", wt.HANDLE),
        ("pwszURLReference", wt.LPWSTR),
        ("dwProvFlags", wt.DWORD),
        ("dwUIContext", wt.DWORD),
        ("pSignatureSettings", ct.c_void_p),
    ]


# Only the leading fields are read, so the real Win32 structures can be cast
# onto these prefixes (the layout of the prefix is identical).
class _SIGNER_HEAD(ct.Structure):
    _fields_ = [("dwVersion", wt.DWORD), ("Issuer", _BLOB),
                ("SerialNumber", _BLOB)]


class _CERT_INFO_HEAD(ct.Structure):
    _fields_ = [("dwVersion", wt.DWORD), ("SerialNumber", _BLOB),
                ("SignatureAlgorithm", _ALGORITHM_ID), ("Issuer", _BLOB)]


_ACTION_GENERIC_VERIFY_V2 = _GUID(
    0x00AAC56B, 0xCD44, 0x11D0,
    (ct.c_ubyte * 8)(0x8C, 0xC2, 0x00, 0xC0, 0x4F, 0xC2, 0x95, 0xEE))

_QUERY_OBJECT_FILE = 1
_QUERY_CONTENT_PKCS7_SIGNED_EMBED = 1 << 10
_QUERY_FORMAT_BINARY = 2
_MSG_SIGNER_INFO_PARAM = 6
_FIND_SUBJECT_CERT = 0x000B0000
_ENCODING = 0x00000001 | 0x00010000  # X509_ASN_ENCODING | PKCS_7_ASN_ENCODING
_NAME_ATTR_TYPE = 3
_OID_ORGANIZATION = b"2.5.4.10"

_UI_NONE = 2
_REVOKE_NONE = 0
_CHOICE_FILE = 1
_STATE_VERIFY = 1
_STATE_CLOSE = 2
_CACHE_ONLY_URL_RETRIEVAL = 0x00001000
_REVOCATION_CHECK_NONE = 0x00000010

_wintrust.WinVerifyTrust.argtypes = [wt.HWND, ct.POINTER(_GUID), ct.c_void_p]
_wintrust.WinVerifyTrust.restype = ct.c_long
_crypt32.CryptQueryObject.argtypes = [
    wt.DWORD, ct.c_void_p, wt.DWORD, wt.DWORD, wt.DWORD,
    ct.POINTER(wt.DWORD), ct.POINTER(wt.DWORD), ct.POINTER(wt.DWORD),
    ct.POINTER(wt.HANDLE), ct.POINTER(wt.HANDLE), ct.POINTER(ct.c_void_p)]
_crypt32.CryptQueryObject.restype = wt.BOOL
_crypt32.CryptMsgGetParam.argtypes = [wt.HANDLE, wt.DWORD, wt.DWORD, ct.c_void_p,
                                     ct.POINTER(wt.DWORD)]
_crypt32.CryptMsgGetParam.restype = wt.BOOL
_crypt32.CertFindCertificateInStore.argtypes = [wt.HANDLE, wt.DWORD, wt.DWORD,
                                                wt.DWORD, ct.c_void_p, ct.c_void_p]
_crypt32.CertFindCertificateInStore.restype = ct.c_void_p
_crypt32.CertGetNameStringW.argtypes = [ct.c_void_p, wt.DWORD, wt.DWORD, ct.c_void_p,
                                       wt.LPWSTR, wt.DWORD]
_crypt32.CertGetNameStringW.restype = wt.DWORD
_crypt32.CertFreeCertificateContext.argtypes = [ct.c_void_p]
_crypt32.CertFreeCertificateContext.restype = wt.BOOL
_crypt32.CertCloseStore.argtypes = [wt.HANDLE, wt.DWORD]
_crypt32.CertCloseStore.restype = wt.BOOL
_crypt32.CryptMsgClose.argtypes = [wt.HANDLE]
_crypt32.CryptMsgClose.restype = wt.BOOL


def _check_trust(path, cache_only):
    file_info = _WINTRUST_FILE_INFO(ct.sizeof(_WINTRUST_FILE_INFO), path, None, None)
    data = _WINTRUST_DATA()
    data.cbStruct = ct.sizeof(_WINTRUST_DATA)
    data.dwUIChoice = _UI_NONE
    data.fdwRevocationChecks = _REVOKE_NONE
    data.dwUnionChoice = _CHOICE_FILE
    data.pFile = ct.pointer(file_info)
    data.dwStateAction = _STATE_VERIFY
    data.dwProvFlags = _REVOCATION_CHECK_NONE
    if cache_only:
        data.dwProvFlags |= _CACHE_ONLY_URL_RETRIEVAL
    result = _wintrust.WinVerifyTrust(
        None, ct.byref(_ACTION_GENERIC_VERIFY_V2), ct.byref(data))
    data.dwStateAction = _STATE_CLOSE
    _wintrust.WinVerifyTrust(None, ct.byref(_ACTION_GENERIC_VERIFY_V2), ct.byref(data))
    return result == 0


def trusted(path):
    """True when Windows trusts the file's Authenticode signature."""
    path = str(path)
    if _check_trust(path, cache_only=True):
        return True
    # The chain may be incomplete locally: allow Windows to fetch it.
    return _check_trust(path, cache_only=False)


def signer_organization(path):
    """Organization (O=) of the certificate that signed the file, or ""."""
    store = wt.HANDLE()
    message = wt.HANDLE()
    if not _crypt32.CryptQueryObject(
            _QUERY_OBJECT_FILE, ct.c_wchar_p(str(path)),
            _QUERY_CONTENT_PKCS7_SIGNED_EMBED, _QUERY_FORMAT_BINARY, 0,
            None, None, None, ct.byref(store), ct.byref(message), None):
        raise ct.WinError(ct.get_last_error())
    try:
        size = wt.DWORD()
        if not _crypt32.CryptMsgGetParam(
                message, _MSG_SIGNER_INFO_PARAM, 0, None, ct.byref(size)):
            raise ct.WinError(ct.get_last_error())
        buffer = ct.create_string_buffer(size.value)
        if not _crypt32.CryptMsgGetParam(
                message, _MSG_SIGNER_INFO_PARAM, 0, buffer, ct.byref(size)):
            raise ct.WinError(ct.get_last_error())
        signer = ct.cast(buffer, ct.POINTER(_SIGNER_HEAD)).contents
        key = _CERT_INFO_HEAD(0, signer.SerialNumber, _ALGORITHM_ID(), signer.Issuer)
        cert = _crypt32.CertFindCertificateInStore(
            store, _ENCODING, 0, _FIND_SUBJECT_CERT, ct.byref(key), None)
        if not cert:
            raise ct.WinError(ct.get_last_error())
        try:
            oid = ct.c_char_p(_OID_ORGANIZATION)
            length = _crypt32.CertGetNameStringW(
                cert, _NAME_ATTR_TYPE, 0, oid, None, 0)
            if not length:
                return ""
            name = ct.create_unicode_buffer(length)
            _crypt32.CertGetNameStringW(cert, _NAME_ATTR_TYPE, 0, oid, name, length)
            return name.value
        finally:
            _crypt32.CertFreeCertificateContext(cert)
    finally:
        _crypt32.CertCloseStore(store, 0)
        _crypt32.CryptMsgClose(message)
