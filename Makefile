NPM ?= npm

.PHONY: install verify-public test build dev ci

install:
	$(NPM) ci --no-audit --no-fund

verify-public:
	$(NPM) run verify:public

test:
	$(NPM) test

build:
	$(NPM) run build

dev:
	$(NPM) run dev

ci: verify-public test build
