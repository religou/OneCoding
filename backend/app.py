import logging
import os

from flask import Flask, Response, g, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException

from . import api, config, db, engine, seed

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(BASE_DIR, 'frontend', 'dist')


def create_app():
    app = Flask(__name__, static_folder=None)
    app.config['MAX_CONTENT_LENGTH'] = config.app_config()['max_body_bytes']
    app.config['JSON_AS_ASCII'] = False
    try:
        app.json.ensure_ascii = False
    except Exception:
        pass

    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')

    api.register_api_hooks(app)
    api.register_error_handlers(app)
    app.register_blueprint(api.api_bp)

    @app.errorhandler(HTTPException)
    def _http_exception(err):
        if request.path.startswith('/api/'):
            payload = {'ok': False, 'error': err.description or '请求失败'}
            response = jsonify(payload)
            response.status_code = err.code or 500
            return response
        return err

    @app.errorhandler(Exception)
    def _unhandled(err):
        if isinstance(err, HTTPException):
            return _http_exception(err)
        app.logger.exception('Unhandled server error')
        if request.path.startswith('/api/'):
            response = jsonify({'ok': False, 'error': '服务器内部错误'})
            response.status_code = 500
            return response
        return 'Internal Server Error', 500

    @app.route('/', defaults={'path': ''})
    @app.route('/<path:path>')
    def serve_spa(path):
        if path.startswith('api/') or path == 'api':
            response = jsonify({'ok': False, 'error': '接口不存在'})
            response.status_code = 404
            return response
        if path and os.path.isfile(os.path.join(DIST_DIR, path)):
            response = send_from_directory(DIST_DIR, path)
            if path.startswith('assets/'):
                response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
            else:
                response.headers['Cache-Control'] = 'no-cache'
            return response
        index = os.path.join(DIST_DIR, 'index.html')
        if os.path.isfile(index):
            response = send_from_directory(DIST_DIR, 'index.html')
            response.headers['Cache-Control'] = 'no-cache'
            return response
        return Response(
            '<!doctype html><meta charset="utf-8"><title>OneCoding</title>'
            '<body style="font-family:system-ui;padding:40px"><h2>OneCoding 前端尚未构建</h2>'
            '<p>请在 <code>frontend/</code> 目录执行 <code>npm install &amp;&amp; npm run build</code>。</p></body>',
            status=200,
            mimetype='text/html; charset=utf-8',
        )

    db.init_schema()
    seed.seed_if_empty()
    engine.start_worker(app)
    with app.app_context():
        try:
            engine.enqueue_missing_suggestions()
        except Exception:
            app.logger.exception('初始化预编码队列失败')

    return app


def main():
    cfg = config.app_config()
    app = create_app()
    print(f"OneCoding Flask server listening on http://localhost:{cfg['port']}", flush=True)
    app.run(host=cfg['host'], port=cfg['port'], threaded=True, use_reloader=False, debug=False)


if __name__ == '__main__':
    main()
