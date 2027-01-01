"""Read short public extracts for blind review without passing credentials or following redirects."""
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from ipaddress import ip_address
import os
import re
import socket
import subprocess
from urllib.parse import urlsplit

from .guidance import review_evidence


class Article(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.ignore = set()

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'svg', 'noscript', 'nav', 'footer', 'form'):
            self.ignore.add(tag)

    def handle_endtag(self, tag):
        self.ignore.discard(tag)

    def handle_data(self, data):
        if not self.ignore:
            self.parts.append(data)


def extract(url):
    # Caller has already checked the canonical URL and the independent privacy verdict.
    host = urlsplit(url).hostname
    try:
        addresses = [ip_address(entry[4][0]) for entry in
                     socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)]
        if not addresses or any(not ip.is_global or ip.is_multicast for ip in addresses):
            return None
        request = subprocess.run(
            ['curl', '--disable', '--silent', '--proto', '=https', '--noproxy', '*',
             '--resolve', f'{host}:443:{addresses[0]}', '--max-filesize', '2000000',
             '--max-time', '12', '--write-out', '\n%{http_code} %{content_type}', '--', url],
            env={'PATH': os.defpath}, capture_output=True, timeout=15, check=True)
        body, status = request.stdout.rsplit(b'\n', 1)
        if not status.lower().startswith((b'200 text/html', b'200 text/plain')) or len(body) > 2_000_000:
            return None
        parser = Article()
        parser.feed(body.decode('utf-8', 'replace'))
        text = ' '.join(' '.join(parser.parts).split())
        text = re.sub(r'\S*@\S+|\b[0-9]{10,}\b', '…', text)
        return text[:9000] if len(text) >= 80 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def source_snapshots(items):
    urls = list(dict.fromkeys(u for item in items for u in item['sources']))
    frozen = {r['来源']: r for r in review_evidence()['逐季出处']}
    pages = {}
    live = [url for url in urls if url not in frozen]
    with ThreadPoolExecutor(max_workers=5) as pool:
        for url, result in zip(live, pool.map(extract, live)):
            if result:
                pages[url] = {'公开原文节选': result}
    for url in urls:
        if url in frozen:
            pages[url] = {'冻结历史样本': frozen[url]}
    return pages
