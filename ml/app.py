"""Loopback-only local web app. The random URL is valid for this process only."""
import argparse,json,secrets,webbrowser,threading,traceback
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from pipeline import Pipeline

def page():
    src=Path(__file__).resolve().parents[1]/'src'
    html=(src/'index.html').read_text(encoding='utf8').split('<script>{{detector}}')[0]
    html=html.replace("connect-src 'none'","connect-src 'self'").replace('3.8','3.9 ML')
    script=(src/'detector.js').read_text(encoding='utf8').split('let job=0,ocr,caption=')[0]
    return (html+(src/'ml-panel.html').read_text(encoding='utf8')+'<script>'+script+
            (src/'ml.js').read_text(encoding='utf8')+'</script></html>').encode()

def serve(port=0,launch=False,watch=False):
    model=Pipeline();lock=threading.Lock()
    token='/'+secrets.token_urlsafe(30)
    class Local(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def send(self,body,kind):
            self.send_response(200)
            self.send_header('Content-Type',kind)
            self.send_header('Content-Length',str(len(body)))
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('X-Frame-Options','DENY')
            self.end_headers();self.wfile.write(body)
        def do_GET(self):
            if self.path!=token or self.headers.get('Host')!=host:return self.send_error(404)
            self.send(page(),'text/html; charset=utf-8')
        def do_POST(self):
            if self.path!=token or self.headers.get('Origin')!=origin or self.headers.get('Host')!=host:return self.send_error(403)
            try:
                length=int(self.headers['Content-Length'])
                if not 0<length<=110000000:return self.send_error(413)
                with lock:
                    request=json.loads(self.rfile.read(length))
                    body=json.dumps(model.run(request),allow_nan=False).encode()
            except Exception:
                traceback.print_exc();return self.send_error(400)
            self.send(body,'application/json')
    http=ThreadingHTTPServer(('127.0.0.1',port),Local)
    host='127.0.0.1:'+str(http.server_port);origin='http://'+host
    print(origin+token,flush=True)
    if launch:webbrowser.open(origin+token)
    if watch:
        import sys
        def on_parent_exit():
            sys.stdin.buffer.read()
            http.shutdown()
        threading.Thread(target=on_parent_exit,daemon=True).start()
    http.serve_forever()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--no-open',action='store_true')
    parser.add_argument('--watch-stdin',action='store_true')
    args=parser.parse_args()
    serve(launch=not args.no_open,watch=args.watch_stdin)
