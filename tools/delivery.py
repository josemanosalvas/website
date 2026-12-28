#!/usr/bin/env python3
"""Exercise the upload ZIP over HTTP, locally or on josemanosalvas.ch."""

import argparse
import re
import shutil
import socket
import struct
import subprocess
import tempfile
import time
from contextlib import closing, contextmanager
from http.client import HTTPConnection, HTTPSConnection
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
BROWSER = "gzip, deflate, br, zstd"
HOST = "josemanosalvas.ch"
VARIANTS = {"br": "index.html.br", "gzip": "index.html.gz", "identity": "index.html"}


@contextmanager
def apache(folder):
    server = shutil.which("httpd") or shutil.which("apache2")
    if not server:
        raise SystemExit("Install Apache 2.4 (apache2-bin on Ubuntu, httpd on Fedora).")
    modules = next(path for path in map(Path, ["/usr/lib/apache2/modules", "/usr/lib64/httpd/modules"])
                   if path.is_dir())
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    # Ubuntu compiles unixd and log_config into the server. Fedora ships them separately.
    names = "mpm_event unixd log_config authz_core mime dir filter deflate rewrite env headers setenvif"
    load = [f'LoadModule {name}_module "{modules}/mod_{name}.so"' for name in names.split()
            if (modules / f"mod_{name}.so").exists()]
    (folder / "mime.types").write_text("text/html html\ntext/plain txt\nimage/png png\napplication/gzip gz\n")
    config = folder / "httpd.conf"
    config.write_text("\n".join(load) + f"""
ServerRoot "{folder}"
ServerName localhost
Listen 127.0.0.1:{port}
PidFile "{folder}/httpd.pid"
ErrorLog /dev/stderr
LogLevel warn
DocumentRoot "{folder}/www"
TypesConfig "{folder}/mime.types"
DirectoryIndex index.html
AddOutputFilterByType DEFLATE text/html
AddLanguage br .br
AddEncoding x-gzip .gz
<Directory "{folder}/www">
    Options FollowSymLinks
    AllowOverride FileInfo
    Require all granted
</Directory>
""")
    with subprocess.Popen([server, "-f", str(config), "-X"]) as process:
        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise SystemExit("Apache failed to start")
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=1):
                        break
                except ConnectionRefusedError:
                    time.sleep(.03)
            else:
                raise SystemExit("Timed out waiting for Apache")
            yield lambda: HTTPConnection("127.0.0.1", port, timeout=5)
        finally:
            process.terminate()


def check(connect, files, local=None):
    def request(accept, path="/", *, method="GET", status=200, headers=None):
        connection = connect()
        try:
            connection.request(method, path, headers={"Accept-Encoding": accept, **(headers or {})})
            response = connection.getresponse()
            body = response.read()
            assert response.status == status, (path, accept, response.status, status)
            if method == "HEAD" or status == 304:
                assert body == b"", (path, accept, "unexpected body")
            return response, body
        finally:
            connection.close()

    def page(accept, expected, path="/", **options):
        response, body = request(accept, path, **options)
        # A 304 can omit representation metadata. Its ETag identifies the cached bytes.
        encoding = response.getheader("Content-Encoding")
        if response.status == 200 or encoding:
            assert (encoding or "identity") == expected, (
                f"{path} requested {accept!r}, expected {expected}, received {encoding or 'identity'}"
            )
        cache = response.getheader("Cache-Control")
        assert cache == "public, max-age=300, stale-while-revalidate=60", (path, "Cache-Control", cache)
        vary = response.getheader("Vary", "")
        assert "accept-encoding" in vary.lower().replace(" ", "").split(","), (path, "Vary", vary)
        assert not response.getheader("Content-Language"), (path, response.getheader("Content-Language"))
        if response.status == 200:
            assert response.headers.get_content_type() == "text/html"
            if options.get("method") != "HEAD":
                assert body == files[VARIANTS[expected]], (path, accept, len(body))
        return response

    for path in ["/", "/index.html"]:
        tags = {}
        for encoding in VARIANTS:
            response = page(encoding, encoding, path)
            tag, modified = response.getheader("ETag"), response.getheader("Last-Modified")
            assert tag and modified and tag not in tags.values()
            tags[encoding] = tag
            headers = {"If-None-Match": tag, "If-Modified-Since": modified}
            reply = page(encoding, encoding, path, status=304, headers=headers)
            assert reply.getheader("ETag") == tag
            page(encoding, encoding, path, status=304, headers={"If-Modified-Since": modified})
            assert page(encoding, encoding, path, method="HEAD").getheader("ETag") == tag
        # Reusing the Brotli validator must never suppress the gzip response.
        page("gzip", "gzip", path, headers={"If-None-Match": tags["br"]})
        page("br", "br", path, headers={"If-None-Match": '"old-release"'})
        request("*;q=0", path, status=406)

    for accept, expected in [
        (BROWSER, "br"), ("", "identity"), ("zstd", "identity"), ("*", "br"),
        ("gzip, BR;q=0", "gzip"), ("br;q=0.8,gzip;q=0.9", "gzip"), ("GZIP, BR", "br"),
        ("br;q=0.01, gzip;q=0.010", "br"), ("br;q=0.001", "br"),
        ("*;q=0, gzip", "gzip"), ("br;q=0, *", "gzip"),
        ("identity;q=1, br;q=0.9", "identity"), ("gzip;q=0, br;q=0.000", "identity"),
    ]:
        page(accept, expected)
    page(BROWSER, "br", "/?v=1")
    request("identity;q=0, br;q=0, gzip;q=0", status=406)
    assert request("identity", "/OFL.txt")[1] == files["OFL.txt"]
    response, image = request(BROWSER, "/social.png")
    assert response.headers.get_content_type() == "image/png" and image == files["social.png"]
    assert image[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", image[16:24]) == (1200, 630)
    print("Brotli, gzip, plain HTML, caching, language, preferences, licence and social image passed.")

    if local:
        for suffix, expected in [("br", "gzip"), ("gz", "identity")]:
            (local / f"index.html.{suffix}").unlink()
            page(BROWSER, expected)
        request("br, identity;q=0", status=406)
        print("Missing compressed files fell back to the next available format.")


def redirects(local=None):
    cases = [(HTTPConnection, HOST, None), (HTTPConnection, "www." + HOST, None),
             (HTTPSConnection, "www." + HOST, "https")]
    if local:
        cases.append((HTTPConnection, HOST, "http"))
    for protocol, host, forwarded in cases:
        with closing(local() if local else protocol(host, timeout=10)) as connection:
            path = "/OFL.txt?from=hola%20sal%C3%BC"
            headers = {"Host": host}
            if local and forwarded:
                headers["X-Forwarded-Proto"] = forwarded
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            assert response.status == 307, (host, response.status)
            assert response.getheader("Location") == f"https://{HOST}{path}", response.getheader("Location")
    print("Canonical redirects kept the path and query.")
    if local:
        with closing(local()) as connection:
            connection.request("GET", "/", headers={"Host": HOST, "Accept-Encoding": BROWSER,
                                                    "X-Forwarded-Proto": "https"})
            response = connection.getresponse()
            assert response.status == 200 and not response.getheader("Location"), response.status
            assert response.getheader("Content-Encoding") == "br"
        print("Forwarded HTTPS reached the canonical host without a redirect.")


def main():
    if not __debug__:
        raise SystemExit("Enable Python assertions to run the HTTP tests.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--live", action="store_true", help="check the public site instead of local Apache")
    args = parser.parse_args()
    with ZipFile(args.package) as archive:
        assert sorted(archive.namelist()) == sorted([*VARIANTS.values(), "OFL.txt", "social.png", ".htaccess"])
        files = {name: archive.read(name) for name in archive.namelist()}
    for name in ["index.html", "OFL.txt", "social.png"]:
        assert files[name] == (ROOT / name).read_bytes(), name
    page = files["index.html"].decode()
    assert f"https://{HOST}/social.png" in page
    label = re.search(r"Page · (\d+(?:\.\d)?) KiB Brotli", page)[1]
    assert float(label) == round(len(files["index.html.br"]) / 1024, int("." in label))
    assert files[".htaccess"] == (ROOT / "tools/infomaniak.htaccess").read_bytes()
    if args.live:
        check(lambda: HTTPSConnection(HOST, timeout=15), files)
        redirects()
        return
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        site = folder / "www"
        site.mkdir()
        for name, data in files.items():
            (site / name).write_bytes(data)
        with apache(folder) as connect:
            redirects(connect)
            check(connect, files, site)


if __name__ == "__main__":
    main()
