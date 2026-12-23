from pathlib import Path
import gzip,base64,json,shutil
root=Path(__file__).resolve().parent.parent
web=root/'web';dist=root/'dist'
assets={}
mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'}
for f in sorted(web.rglob('*')):
 if f.is_file():assets['/'+f.relative_to(web).as_posix()]=[mime[f.suffix],base64.b64encode(gzip.compress(f.read_bytes(),mtime=0)).decode()]
content=json.loads((web/'content.json').read_text())
if dist.exists():shutil.rmtree(dist)
(dist/'server').mkdir(parents=True)
manifest=root/'.openai/hosting.json'
if manifest.exists():
 (dist/'.openai').mkdir();shutil.copy(manifest,dist/'.openai/hosting.json')
shutil.copytree(root/'drizzle',dist/'drizzle')
code='const ASSETS='+json.dumps(assets,separators=(',',':'))+';\nconst CONTENT='+json.dumps(content,ensure_ascii=False,separators=(',',':'))+';\n'+(root/'worker/index.mjs').read_text()
(dist/'server/index.js').write_text(code)
print('Built Worker:',len(code.encode()),'bytes; gzip',len(gzip.compress(code.encode())))
