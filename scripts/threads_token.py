#!/usr/bin/env python3
"""Threads の長期アクセストークン（約60日）を取得・更新するスクリプト.

使い方（どちらもトークンの値は画面に表示しません）:
  python3 scripts/threads_token.py login     # 初回: ブラウザで許可 → 長期トークンを .env に保存
  python3 scripts/threads_token.py refresh   # 更新: .env のトークンを新しい60日トークンに差し替え
  オプション --gh : 取得したトークンを GitHub Secrets (THREADS_ACCESS_TOKEN) にも登録（gh CLI 使用）

login に必要な .env の値: THREADS_APP_ID, THREADS_APP_SECRET, THREADS_REDIRECT_URI
（REDIRECT_URI は Meta のアプリ設定「リダイレクトコールバックURL」に登録したものと同じにする）

GitHub Actions では refresh を環境変数だけで実行し、ワークフローが gh secret set で書き戻す。
"""

import datetime as dt
import getpass
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT / ".env"
GRAPH = "https://graph.threads.net"


def load_env():
    values = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                values[k.strip()] = v.strip()
    for k, v in values.items():
        os.environ.setdefault(k, v)


def set_env_value(key, value):
    """.env の key を書き換える（なければ追記）."""
    lines = ENV_FILE.read_text(encoding="utf-8").splitlines() if ENV_FILE.exists() else []
    out, done = [], False
    for line in lines:
        if re.match(rf"\s*{re.escape(key)}\s*=", line):
            out.append(f"{key}={value}"); done = True
        else:
            out.append(line)
    if not done:
        out.append(f"{key}={value}")
    ENV_FILE.write_text("\n".join(out) + "\n", encoding="utf-8")
    os.chmod(ENV_FILE, 0o600)


def call(method, url, params):
    data = None
    if method == "GET":
        url += "?" + urllib.parse.urlencode(params)
    else:
        data = urllib.parse.urlencode(params).encode()
    req = urllib.request.Request(url, data=data, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"[error] HTTP {e.code}: {e.read().decode()[:300]}") from None


def need(name):
    v = os.environ.get(name, "").strip()
    if not v:
        raise SystemExit(f"[error] {name} を .env に設定してください")
    return v


def save(token, expires_in, user_id=None, to_github=False):
    expires = dt.date.today() + dt.timedelta(seconds=int(expires_in))
    if os.environ.get("GITHUB_ACTIONS") == "true":
        # Actions: ログに出ないよう隠してからファイルに書き、次のステップで Secret を更新する
        print(f"::add-mask::{token}")
        (Path(os.environ["RUNNER_TEMP"]) / "new_token").write_text(token)
        print(f"新しいトークンを取得しました（有効期限の目安: {expires}）")
        return
    set_env_value("THREADS_ACCESS_TOKEN", token)
    if user_id:
        set_env_value("THREADS_USER_ID", str(user_id))
    print(f".env に保存しました（有効期限の目安: {expires}）")
    if to_github:
        subprocess.run(["gh", "secret", "set", "THREADS_ACCESS_TOKEN"], input=token.encode(), check=True)
        if user_id:
            subprocess.run(["gh", "secret", "set", "THREADS_USER_ID"], input=str(user_id).encode(), check=True)
        print("GitHub Secrets にも登録しました")


def login(to_github):
    app_id, secret = need("THREADS_APP_ID"), need("THREADS_APP_SECRET")
    redirect = need("THREADS_REDIRECT_URI")
    url = "https://threads.com/oauth/authorize?" + urllib.parse.urlencode({
        "client_id": app_id,
        "redirect_uri": redirect,
        "scope": "threads_basic,threads_content_publish",
        "response_type": "code",
    })
    print("1) 次のURLをブラウザで開き、Threadsアカウントで「許可」を押してください:\n")
    print(url + "\n")
    print("2) 移動した先のページのアドレス（URL全体）をコピーして、下に貼り付けてください。")
    print("   ※ページが表示できなくても大丈夫です。入力内容は画面に表示されません。")
    pasted = getpass.getpass("URL: ").strip()
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(pasted).query)
    code = (qs.get("code") or [pasted])[0].split("#")[0]

    short = call("POST", f"{GRAPH}/oauth/access_token", {
        "client_id": app_id, "client_secret": secret, "code": code,
        "grant_type": "authorization_code", "redirect_uri": redirect,
    })
    long = call("GET", f"{GRAPH}/access_token", {
        "grant_type": "th_exchange_token", "client_secret": secret,
        "access_token": short["access_token"],
    })
    save(long["access_token"], long.get("expires_in", 5184000), short.get("user_id"), to_github)


def refresh(to_github):
    token = need("THREADS_ACCESS_TOKEN")
    res = call("GET", f"{GRAPH}/refresh_access_token", {
        "grant_type": "th_refresh_token", "access_token": token,
    })
    save(res["access_token"], res.get("expires_in", 5184000), None, to_github)


def main():
    load_env()
    to_github = "--gh" in sys.argv
    if "login" in sys.argv:
        login(to_github)
    elif "refresh" in sys.argv:
        refresh(to_github)
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
