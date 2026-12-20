# External caretaker notifications

Saathi keeps details in the caretaker inbox. Email or text subscribers to a dedicated Amazon SNS topic can receive a generic sign-in reminder after the patient turns on external notifications. The same reminder covers a daily report and an urgent check-in, and carries only the subject “Saathi update” and the text “A new update is available. Open Saathi and sign in to view it.”

## Enable delivery for one care team

1. Enable Cognito sign-in for this deployment. Give the patient and their caretaker the same `custom:care_id` in the configured user pool, with membership in their respective Saathi groups.
2. Create a standard SNS topic dedicated to that care team. Add and confirm the intended caretaker’s subscription in AWS. Review all subscriptions on the topic when the recipient changes.
3. Grant the application’s AWS role `sns:Publish` on that topic ARN. The AWS SDK uses the standard credential chain and the region in the ARN.
4. Set `SAATHI_SNS_TOPIC_ARN` to the dedicated topic ARN and `SAATHI_SNS_CARE_ID` to the matching Cognito `custom:care_id`. Restart Saathi with those settings. Leave both unset for the local demo.
5. Sign in as the patient and open caretaker sharing. Select the kinds of updates to share and turn on **External notifications**. New inbox updates of the selected kinds can now trigger SNS reminders. The recipient opens Saathi and signs in to read each update.

Changing the caretaker’s name or relationship ends the previous external opt-in and clears the inbox. Confirm the dedicated topic reaches the intended caretaker before enabling external notifications again. Changing the configured pool, care ID, or topic also resets the opt-in and clears queued external reminders. Disabling a type of update cancels its pending reminders. Removing the caretaker or turning off external notifications cancels all pending reminders. A reminder already being sent can still arrive.

The worker keeps pending reminders in SQLite so it can retry after a restart. After three attempts it discards the reminder and the inbox update remains readable. Standard SNS can deliver a reminder more than once. SNS acceptance confirms publication to the topic. Receipt depends on the confirmed subscription and its delivery channel. Urgent check-in requests are for the caretaker and do not contact emergency services.

Run `.venv/bin/python -m pytest -q tests/test_delivery.py` to exercise the delivery flow with a stubbed SNS client.
