#!/usr/bin/env python3
"""Pull the live archive from the server into this repository and commit it.

The archive on the server is the only copy that is up to date. This keeps an
off-server copy in git. It needs two things that are deliberately not in the
repository:

  access.txt            in the repository root (git-ignored): the hosting
                        credential, a bearer token
  ISITQWEN_MCP_URL      the hosting MCP endpoint, for example
                        https://<server>/mcp

The endpoint must be an https:// address and must not redirect: the credential
is sent to that address and to nowhere else.

Usage:  ISITQWEN_MCP_URL=https://<server>/mcp python3 scripts/pull-archive.py
"""
import datetime
import json
import os
import pathlib
import re
import subprocess
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = "apps/isitqwen"
FILES = ["data/releases.jsonl", "data/stats.json", "data/state.json", "data/lineage.json"]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """The credential must never follow a redirect to another address."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError(f"the MCP endpoint redirected to {newurl}; refusing to send the credential there")


class Mcp:
    """A minimal MCP client over streamable HTTP."""

    def __init__(self, endpoint, token):
        if not endpoint.startswith("https://"):
            raise RuntimeError("the MCP endpoint must be an https:// address")
        self.endpoint = endpoint
        self.token = token
        self.opener = urllib.request.build_opener(NoRedirect)
        self.session = None
        self.counter = 0
        self.rpc("initialize", {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "isitqwen-pull-archive", "version": "1.0"},
        })
        self.rpc("notifications/initialized", None, notify=True)

    def rpc(self, method, params, notify=False):
        self.counter += 1
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        if not notify:
            body["id"] = self.counter
        request = urllib.request.Request(self.endpoint, data=json.dumps(body).encode(), method="POST")
        request.add_header("Authorization", f"Bearer {self.token}")
        request.add_header("Content-Type", "application/json")
        request.add_header("Accept", "application/json, text/event-stream")
        if self.session:
            request.add_header("Mcp-Session-Id", self.session)
        with self.opener.open(request, timeout=300) as response:
            if not self.session:
                self.session = response.headers.get("mcp-session-id")
            raw = response.read().decode()
        result = None
        for line in raw.splitlines():
            if line.startswith("data: "):
                try:
                    result = json.loads(line[6:])
                except ValueError:
                    pass
        return result

    def tool(self, name, arguments):
        result = self.rpc("tools/call", {"name": name, "arguments": arguments})
        if not result or "error" in result:
            raise RuntimeError(f"{name}: {result}")
        payload = result["result"]
        text = "\n".join(part.get("text", "") for part in payload.get("content", []) if part.get("type") == "text")
        if payload.get("isError"):
            raise RuntimeError(f"{name} failed: {text}")
        return text


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True)


def main():
    endpoint = os.environ.get("ISITQWEN_MCP_URL")
    if not endpoint:
        sys.exit("set ISITQWEN_MCP_URL to the hosting MCP endpoint")
    try:
        source = (ROOT / "access.txt").read_text(encoding="utf-8", errors="replace")
    except FileNotFoundError:
        sys.exit("access.txt is missing")
    token = re.search(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", source)
    if not token:
        sys.exit("no credential found in access.txt")

    mcp = Mcp(endpoint, token.group(0))
    for name in FILES:
        content = json.loads(mcp.tool("fs_read", {"root": "home", "path": f"{APP}/{name}"}))["content"]
        (ROOT / name).write_text(content, encoding="utf-8")
        print(f"pulled {name} ({len(content.encode())} bytes)")

    git("add", "--", *FILES)
    if git("diff", "--cached", "--quiet").returncode == 0:
        print("the archive has not changed since the last snapshot")
        return
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    commit = git("commit", "-q", "-m", f"Archive snapshot {stamp}")
    if commit.returncode != 0:
        sys.exit(commit.stderr.strip())
    print("committed", git("rev-parse", "--short", "HEAD").stdout.strip())


if __name__ == "__main__":
    main()
