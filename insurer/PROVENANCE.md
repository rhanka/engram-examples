# Synthetic data provenance

The Engram examples contributors composed this fictional insurer, its people, organisations, products, locations, terms, schema, events and evaluation cases for demonstration. The file shapes and limits follow the consumer contracts. No production records, copied catalogues, purchased definitions, vendor diagrams or real contact details were used. The insurer data is dedicated to the public domain under [CC0-1.0](CC0-1.0.txt).

The authored schema in `seeds/` is the sole editable logical model. [Input hashes](inputs.json) pin the seed blocks. The generated [lineage](release/lineage.json) identifies their origin, rights and rule version. Each release manifest records the input digest and individual output digests. Gold answers stay outside discovery inputs.

Before distribution set `EXAMPLES_DENY_LIST` to a private file containing one term per line. The root path `.examples-deny-list` is ignored by Git. The build scans seed and release paths and contents. The tests also scan the answer file. Without the variable the check uses generic placeholders only. The scan folds case, accents, punctuation and a limited set of lookalikes. A passing scan cannot establish that a fictional name has never been used. No private list, independent originality review or reviewer signature is distributed here.
