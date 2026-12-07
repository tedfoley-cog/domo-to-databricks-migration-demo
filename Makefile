# Offline Domo -> Databricks migration harness. No Domo or Databricks credentials needed.
PYTHON ?= $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)
PORT ?= 8765
export PYTHON

.PHONY: setup inventory migrate reconcile workbench serve lint test test-ui check reset-demo

setup:                ## create .venv, install Python + Node deps and the Playwright browser
	python3 -m venv .venv
	.venv/bin/pip install -q -r requirements.txt
	cd workbench && npm ci && npx playwright install chromium

inventory:            ## parse the Domo export -> reports/inventory.json + workbench data
	$(PYTHON) -m migration inventory

migrate:              ## run the local Spark Declarative Pipeline, reconcile, publish workbench data
	$(PYTHON) -m migration all

reconcile:            ## re-run reconciliation against the last pipeline build
	$(PYTHON) -m migration reconcile

workbench:            ## build the workbench UI
	cd workbench && npm run build

serve: workbench      ## serve the workbench + API on http://127.0.0.1:$(PORT)
	$(PYTHON) -m migration serve --port $(PORT)

lint:
	$(PYTHON) -m ruff check migration tests
	cd workbench && npm run typecheck

test:                 ## unit + integration tests
	$(PYTHON) -m pytest -q

test-ui:              ## headless Playwright suite (builds and serves the workbench itself)
	cd workbench && npx playwright test

check: lint test test-ui

reset-demo:           ## put the Databricks target back to day zero (discards converted code!)
	git checkout -- databricks
	git clean -fdq databricks
	rm -rf build reports workbench/public/data
