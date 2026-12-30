#!/usr/bin/env python3
"""Export the read-only GoldTrace web app as a GitHub Pages static snapshot."""

import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "pages-dist"
NODE = os.environ.get("NODE_BIN") or shutil.which("node") or "node"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def fetch_json(port, path):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/{path}", timeout=30) as response:
        return response.read()


def write_patched_assets(out):
    assets = [
        "index.html", "app.js", "style.css", "icons.js", "library.js",
        "impact.js", "compare.js", "predict.js", "validation.html", "api.md", "daily.md",
    ]
    for name in assets:
        shutil.copy2(ROOT / "public" / name, out / name)

    index = (out / "index.html").read_text(encoding="utf-8-sig")
    for old, new in [
        ('href="/style.css"', 'href="./style.css"'),
        ('src="/app.js"', 'src="./app.js"'),
        ('href="/api.md"', 'href="./api.md"'),
        ('href="/daily.md"', 'href="./daily.md"'),
        ('href="/validation.html"', 'href="./validation.html"'),
    ]:
        index = index.replace(old, new)
    index = index.replace(
        '<script type="module" src="./app.js"></script>',
        '<script>window.GOLD_STATIC=1</script><script type="module" src="./app.js"></script>',
    )
    index = index.replace(
        "<title>金迹 GoldTrace · 黄金市场历史图谱</title>",
        "<title>金迹 GoldTrace · 黄金市场历史图谱</title>",
    )
    (out / "index.html").write_text(index, encoding="utf-8")

    app = (out / "app.js").read_text(encoding="utf-8-sig")
    old = """async function request(path,body){
 let r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Atlas':'local'},body:JSON.stringify(body)}:{})
 if(r.status===401){location.reload();throw Error('授权已过期')}
 let data=await r.json();if(!r.ok)throw Error(data.error);return data
}"""
    new = """async function request(path,body){
 if(window.GOLD_STATIC){
  if(body)throw Error('静态分享版为只读，不能保存修改')
  const key=path.split('?')[0].replaceAll('/','_')
  let r=await fetch('./api/'+key+'.json')
  let data=await r.json();if(!r.ok)throw Error(data.error||'静态数据读取失败');return data
 }
 let r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Atlas':'local'},body:JSON.stringify(body)}:{})
 if(r.status===401){location.reload();throw Error('授权已过期')}
 let data=await r.json();if(!r.ok)throw Error(data.error);return data
}"""
    if old not in app:
        raise RuntimeError("app.js request() shape changed; update static exporter")
    app = app.replace(old, new)
    app = app.replace(
        "setInterval(async()=>{",
        "setInterval(async()=>{\n if(window.GOLD_STATIC)return",
        1,
    )
    app = app.replace('href="/daily.md"', 'href="./daily.md"')
    (out / "app.js").write_text(app, encoding="utf-8")


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "api").mkdir(parents=True)

    port = free_port()
    env = dict(os.environ, GOLD_DB=":memory:", SITE_PORT=str(port), GOLD_NEWS="off")
    server = subprocess.Popen(
        [NODE, "site.mjs", "--dev"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        deadline = time.time() + 20
        while time.time() < deadline:
            if server.poll() is not None:
                raise RuntimeError("site server exited during export: " + (server.stdout.read() if server.stdout else ""))
            try:
                fetch_json(port, "v1/version")
                break
            except Exception:
                time.sleep(0.25)
        else:
            raise RuntimeError("site server did not become ready")

        for name in ["v1/history", "v1/predictions", "v1/version"]:
            (OUT / "api" / (name.replace("/", "_") + ".json")).write_bytes(fetch_json(port, name))
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()

    write_patched_assets(OUT)
    try:
        subprocess.run(
            [sys.executable, "scripts/weekly_live.py", "--output", str(OUT / "api" / "v1_weekly_model.json")],
            cwd=ROOT,
            check=True,
            timeout=240,
        )
    except Exception as exc:
        print("weekly model export unavailable:", exc)
        (OUT / "api" / "v1_weekly_model.json").write_text(json.dumps({
            "status": "unavailable",
            "error": "模型二数据暂时未能生成",
        }, ensure_ascii=False), encoding="utf-8")
    shutil.copy2(ROOT / "云端持续更新.md", OUT / "云端持续更新.md")
    (OUT / ".nojekyll").write_text("", encoding="utf-8")
    commit = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True, capture_output=True, check=False
    ).stdout.strip()
    (OUT / "build.json").write_text(json.dumps({
        "commit": commit,
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "GoldTrace live-data static export",
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"exported {OUT}")


if __name__ == "__main__":
    main()
