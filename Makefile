.PHONY: run migrate test lint worker

run:
python manage.py runserver --settings=config.settings.dev

migrate:
python manage.py migrate --settings=config.settings.dev

test:
pytest

worker:
celery -A config.celery.app worker -l info
