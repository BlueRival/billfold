## When a sign-in ends unnoticed {#what-it-does}

A customer connects their books in spring and opens the first report in autumn. At some accounting systems, a sign-in that nobody used has ended by then.

With `@billfold/auth`, your app runs one function every hour. It refreshes each sign-in halfway to its end. When only the customer can bring a sign-in back, your app is told.

When several of your servers need the same sign-in at once, one of them refreshes it and the others wait.

## What you connect to it {#what-you-connect}

The package runs inside your web app and uses your database. You connect both through two small interfaces. The testkit in the package checks your code for each of them.

The package is optional. You can also write the sign-in yourself with `@billfold/server`.

## Setup {#setup}

Before 1.0.0, a new minor version such as 0.2.0 can change how you use the package.

The README has a first example, each setting, the two routes, and the rules for your database.

[README of @billfold/auth](https://github.com/BlueRival/billfold-auth#readme)
