"""
SSRF protection for webhook URLs. Tenants choose where we send HTTP requests,
so we only allow https URLs whose host resolves to public internet addresses
(no localhost, private ranges, or cloud metadata endpoints).
"""
import ipaddress
import socket
from urllib.parse import urlparse


def assert_public_https_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("Webhook URL must start with https://")
    if parsed.username or parsed.password:
        raise ValueError("Webhook URL must not contain credentials")
    try:
        infos = socket.getaddrinfo(parsed.hostname, parsed.port or 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise ValueError("Webhook URL host could not be resolved")
    for info in infos:
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise ValueError("Webhook URL must point to a public address")
