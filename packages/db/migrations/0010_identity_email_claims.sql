-- Root owns migrations 0010+; 0005–0009 remain reserved for F-093.
-- Email snapshots use Keycloak token iat; old valid tokens cannot roll verified identity back.
ALTER TABLE users ADD COLUMN email_claims_iat bigint NOT NULL DEFAULT 0 CHECK (email_claims_iat >= 0);
