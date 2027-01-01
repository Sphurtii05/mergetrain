## Activity 1: Queue logic review
Asked: Build the queue decision logic with tests.
Generated: decideQueue and its tests; all 27 passed.
I checked: Reviewed the code with AI help and found a late old result could overwrite the current one.
Changed: Asked CodeZero to select only the matching result and add tests.
Result: 29 tests pass.


## Activity 2: Authentication backend
Asked: Build the server, models, registration and login.
Generated: Express app, four models, auth routes, middleware and tests.
I checked: 37 tests passed; tested registration and login in Postman.
Changed: Asked for extra security rules before approving (no self-assigned admin, JWT expiry, JSON string storage).
Result: Login works with MongoDB Atlas.

## Activity 3: Queue worker
Asked: Build the worker with leased jobs, worker-thread checks and safe merging.
Generated: The worker and its tests.
I checked: 48 tests passed; ran the dbUrl example against Atlas.
Result: A merged and B was rejected.

## Activity 4: Frontend
Asked: Build React screens and a train animation with a 2D fallback.
Generated: The pages, then 2D and 3D train scenes.
I checked: Ran the dbUrl example in the browser.
Changed: Handled a crash on a rejected change with no saved reason.
Result: Merged and rejected changes show correctly, and the client build passes.