Commit each logical change, with its unit tests, as soon as it works: the schema and its tests, then the service and its tests, then the router and its tests. Each commit leaves the code running and the tests green. A `README.md` update goes in the commit that made it necessary.

Before each commit, show the user the files and the message, and commit on their yes. If they already told you to commit this change, that is the yes. Each yes covers one commit.

Push only when the user asks or approves, one push per yes. Work reaches `main` through a merge request.

The message is one imperative line under 72 characters that says what changed, such as "Add quiz table". No body.

