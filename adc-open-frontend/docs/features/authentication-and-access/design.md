# Authentication And Access Design

> Technical implementation is documented in [README.md](README.md).

Authentication is kept at the application edge: pages assume the current user
comes from Umi initial state, while `canAdmin` derives the admin menu and route
access from `currentUser.access`. The redirect validation prevents an untrusted
query string from sending users to another origin after login.

The included credentials and mobile flow are demo behavior. They are useful for
the starter application but must be replaced with real server authentication
before production use.
