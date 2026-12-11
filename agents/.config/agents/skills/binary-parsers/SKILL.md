---
name: binary-parsers
description: Binary wire-format parsers and serializers.
---

# Binary parsers

Follow these rules when parsing binary data, because a parser reads untrusted input:

- Parse, don't validate.
- Check every length before you read.
- Read in wire order.
- Reject, do not repair.
- Make the parser total.
- Decode into enums.
- Write the parser and serializer as a pair.
- Fuzz the parser.
- Use a parser library or one shared reader.
