web: gunicorn config.wsgi:application --config gunicorn.conf.py
worker: celery -A config.celery.app worker -l info
