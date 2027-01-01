# Security policy

## Use at your own risk

- Version 0 of any software from BlueRival or its subsidiaries is strictly for non-production use.
  You use it at your own risk.
- You also use our production software, version 1 and newer, at your own risk. None of our software
  has a warranty.

## Reporting a vulnerability

Do not open a public issue for a vulnerability.

Report it privately through GitHub: https://github.com/BlueRival/billfold/security/advisories/new (the **Security** tab
of the repository, then **Report a vulnerability**). Include the version of Billfold and of the connector package, the
Node.js version, what goes wrong, and, if you can, the steps to reproduce it. Never include a real access token, client
secret or customer data in the report.

## What happens next

- We read every report.
- There is no service level (SLA) for version 0: we do not promise when a report is answered or when
  a problem is fixed.
- If we publish an advisory, it credits the reporter, unless they ask not to be named.

## Supported versions

Every version before 1.0.0 is a pre-release. Only the newest release gets security fixes.

| Version                   | Security fixes            |
| ------------------------- | ------------------------- |
| The newest 0.y.z release  | With no promise of a time |
| Every older 0.y.z release | No                        |
