// Created by angular-agent-factory because the workspace had no ESLint config.
// Needs: npm i -D eslint typescript-eslint
// Add your own configs to the array; the domain-purity block applies only to the
// paths declared in factory.domain.json.
import tseslint from 'typescript-eslint';
import { domainPurity } from './.factory/sensors/eslint-domain.mjs';

export default [...domainPurity({ parser: tseslint.parser, root: import.meta.dirname })];
