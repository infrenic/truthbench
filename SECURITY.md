# Security

TruthBench runs locally against model APIs you configure. It stores no credentials: keys are read from environment
variables (`NVIDIA_API_KEY`) or a local file, never from the repository.

If you find a security problem (for example a way for a submitted adapter or dataset to run code or leak a key),
email **hello@infrenic.com** instead of opening a public issue. We will reply within a few working days.

If you accidentally committed a key in a pull request, revoke it at the provider first; deleting the commit does
not make it secret again.
