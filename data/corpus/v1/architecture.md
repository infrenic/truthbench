# Platform architecture

Lumora is built from small services.

- The Billing API depends on the Ledger Service for background work.
- The Notification Service depends on the Message Bus for all writes.
- The Search API depends on the Index Builder for every request.
- The Sync Client depends on the Delta Engine for every request.

## Deployment
All services are deployed several times a day.
