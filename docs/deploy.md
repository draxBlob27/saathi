# Deploy a private-account Saathi demo to AWS

Use fictional data. The HTTPS site and sign-in page are public. The app requires an invited Cognito account to open a journey. This is a single-host demo with brief downtime on updates and no automatic failover. The container includes scripted audio. It omits the optional local transcription model.

## Plan and check offline

Run from the repository root. The dry run checks files and parameter formats and prints the intended actions without starting Docker or contacting AWS. The tests substitute command-line fakes for AWS, Docker and HTTP.

```sh
deploy/deploy.sh --dry-run
python3 deploy/test_deploy.py
# Optional static checks with cfn-lint and shellcheck installed
cfn-lint deploy/registry.yaml deploy/app.yaml
shellcheck deploy/deploy.sh
```

## Create or update

Use Bash, Docker with Linux amd64 build support, AWS CLI v2, OpenSSL and curl. Choose a dedicated AWS sandbox and verify the account before applying. The deployer needs CloudFormation create/update permissions, permission to manage the resources in both templates, pass the EC2 role, create service-linked roles on first use, read the public Amazon Linux AMI parameter and push ECR images. Use short-lived credentials. Keep access keys out of environment files and build arguments.

**Applying incurs charges.** Budget for continuous EC2 t3.small usage, possible burst credits, one public IPv4 address, 20 GiB of gp3 disks, retained snapshots, ECR storage, API Gateway requests, Cloud Map discovery, data transfer and Cognito usage. Optional model calls and SNS delivery have separate costs. Request throttling limits bursts but does not cap spending. Set a budget alert and review [regional pricing](https://calculator.aws/) first.

```sh
export AWS_PROFILE=my-sandbox AWS_REGION=ap-south-1 SAATHI_STACK=saathi
aws sso login --profile "$AWS_PROFILE"  # for an existing IAM Identity Center profile
aws sts get-caller-identity
deploy/deploy.sh --apply
```

Choose an unused stack name with 1–40 lowercase letters, digits or hyphens, starting with a letter. The default region is Mumbai. If changing region, check availability of t3.small and [API Gateway VPC links](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html) in the first available zone. The templates target commercial AWS regions.

The script builds the current checkout, deploys the `$SAATHI_STACK-images` stack, pushes a new immutable ECR tag, then deploys `$SAATHI_STACK` using the image digest. An EC2 timer reads one non-secret SSM parameter every minute and pulls the release before stopping the prior container. Only grant trusted deployers write access to this parameter and repository. The registry retains the ten newest pushes. Repeat the command with the same environment to update the app. Keep the pinned AMI and data volume in place on ordinary updates. Changes to the bootstrap script require a planned host rebuild and backup, since cloud-init runs once.

The script waits for HTTP 200 and the new release header at `/api/health`, then checks that an anonymous journey returns 401 and login returns a Cognito redirect with a secure cookie. It reports the HTTPS URL, user pool ID and optional topic ARN. No user accounts or subscriptions are created automatically. A successful infrastructure update alone does not establish a working sign-in or successful message delivery.

## Invite and exercise a team

Generate a unique ID for one fictional patient. Save it for that team. Use a separate controlled email address for each role. **Creating a user sends a real invitation by email.** Use only consenting recipients.

```sh
pool=$(aws cloudformation describe-stacks --stack-name "$SAATHI_STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='PoolId'].OutputValue | [0]" --output text)
care=$(openssl rand -hex 24)
# Repeat the following block for each team member, keeping the same care value.
email=replace-with-consenting-address@example.invalid
group=saathi-patient
username=$(aws cognito-idp admin-create-user --user-pool-id "$pool" --username "$email" \
  --desired-delivery-mediums EMAIL \
  --user-attributes "Name=email,Value=$email" "Name=custom:care_id,Value=$care" \
  --query User.Username --output text)
aws cognito-idp admin-add-user-to-group --user-pool-id "$pool" \
  --username "$username" --group-name "$group"
```

Each user belongs to exactly one of `saathi-patient`, `saathi-primary`, `saathi-covering` and `saathi-caretaker`. The immutable care ID must match only within the team. See [account and session behavior](identity.md).

Open the reported URL in separate browser profiles and complete each first sign-in. Confirm that the covering account cannot open records when the patient waits, then repeat with consent and check the packet and callback. Use a second care ID to verify isolation. Sign out and verify that the journey again requires authentication.

## Optional paid integrations

- For Bedrock, export `SAATHI_BEDROCK_MODEL_ID` before applying. Use an accessible direct regional foundation model supporting Converse, system prompts and temperature zero. The role can invoke only the selected model in this region. Cross-region inference profiles require different permissions. Leave the variable empty to disable it.
- For SNS, export `SAATHI_SNS_CARE_ID="$care"` and reapply. The stack creates a dedicated standard topic, sets the topic ARN and grants publication to that topic only. Confirm the intended caretaker's subscription separately and follow [patient opt-in and delivery checks](delivery.md). Creating a subscription can send a real confirmation. Keep the same care ID on future releases. The script blocks reassignment or removal to prevent accidental topic reuse or subscription loss. To stop alerts, turn off external notifications and remove the subscription. Use a separate deployment for another team.

## Networking and recovery

API Gateway terminates TLS at its managed HTTPS URL. A VPC link reaches the instance's private IP via AWS Cloud Map. The security group permits port 8080 only from the link and outbound HTTPS for package downloads and AWS APIs. No SSH port, load balancer, NAT gateway, custom domain or certificate setup is needed. The host has a public IPv4 address for outbound access. nginx sets the canonical host and HTTPS scheme, passes browser Origin, cookies and redirects through, and proxies to the loopback-only Docker port. Leave gateway and proxy access logs disabled to avoid recording OAuth codes. The proxy limits bodies to 1 MiB, enough for the current 800,000-byte audio limit. The HTTP API has a 30-second integration timeout.

The container uses UID 10001 with SQLite under `/data` on an encrypted 4 GiB EBS volume. IMDSv2 supplies temporary instance role credentials. The app has no AWS keys in its image. Back up the volume before migrations. There is no rolling database rollback or scheduled backup.

If a release times out, resources can still be billable. Check CloudFormation stack events and the EC2 system log for package installation, ECR pull and startup errors. Verify the Cloud Map registration and VPC link status. Retry after correcting the failure. To restore a prior application version, rebuild a compatible checkout against the same stack. If a fresh create ends in `ROLLBACK_COMPLETE`, delete that failed stack before retrying.

## Tear down

Review the account and stack names first. This removes the users, topic and subscriptions, running service and images. Stop the host before detaching the database. Save the volume ID to locate its retained snapshot.

```sh
aws sts get-caller-identity
aws cloudformation describe-stacks --stack-name "$SAATHI_STACK" --query 'Stacks[0].Outputs'
host=$(aws cloudformation describe-stacks --stack-name "$SAATHI_STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='HostId'].OutputValue | [0]" --output text)
aws ec2 stop-instances --instance-ids "$host"
aws ec2 wait instance-stopped --instance-ids "$host"
aws cloudformation delete-stack --stack-name "$SAATHI_STACK"
aws cloudformation wait stack-delete-complete --stack-name "$SAATHI_STACK"
aws cloudformation delete-stack --stack-name "$SAATHI_STACK-images"
aws cloudformation wait stack-delete-complete --stack-name "$SAATHI_STACK-images"
```

The data volume's final encrypted snapshot remains billable. Review snapshots by original volume ID under EC2 → Snapshots and delete the matching snapshot when the demo data can be discarded. If creation failed partway, inspect which stacks and resources exist and remove those individually.
