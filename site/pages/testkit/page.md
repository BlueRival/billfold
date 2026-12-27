## How the testkit checks your connector {#what-it-does}

The testkit uses a mock of `fetch` to replay recorded answers from the accounting system without sending a request. With a mock clock, retries and rate limits run without waiting.

The connector contract says what billfold expects from your connector. The testkit lists each requirement your connector doesn't meet.

The client suite uses a real test company the way an app would. It writes records, reads them back and checks the reports. It's the same suite for every accounting system.

The testkit also signs you in to the test company, keeps the credentials in a file on your computer and can record each answer for a fixture. Recordings leave out the sign-in requests, which hold tokens.

## How to import the testkit {#how-to-get-it}

The testkit comes with the `@billfold/server` package on npm. Import it from `@billfold/server/testkit`. This is a test release, and anything in it can change before 1.0.0.

## Examples and connector requirements {#read-more}

[The guide to the testkit](https://github.com/BlueRival/billfold/blob/main/docs/testkit.md) has an example for each function. [The connector contract](https://github.com/BlueRival/billfold/blob/main/.agents/connector-contract.md) says what a connector must do.
