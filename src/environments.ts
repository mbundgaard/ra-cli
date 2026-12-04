import { CliError, Exit } from './output.js';

// Public service endpoints, not customer identity or credentials.
export const environments = {
  mte2: {
    authUrl: 'https://ors-idm.mte2.oraclerestaurants.com',
    apiUrl: 'https://simphony-home.mte2.oraclerestaurants.com',
  },
  mte5: {
    authUrl: 'https://ors-idm.mte5.oraclerestaurants.com',
    apiUrl: 'https://simphony-home.mte5.oraclerestaurants.com',
  },
} as const;

export function environment(name: string): { authUrl: string; apiUrl: string } {
  if (!Object.hasOwn(environments, name)) {
    throw new CliError(Exit.usage, 'Unknown environment; run ra auth env. For custom endpoints supply --auth-url and --api-url without --env.');
  }
  return { ...environments[name as keyof typeof environments] };
}
