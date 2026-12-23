/**
 * LEGAL-STOP-1223: a record the law obliges us to keep (money, tax and the documents that prove them) is never deleted before its legal period ends.
 * Until the deletion code keeps those records, no workspace deletion runs and no decided InstaPay proof is deleted. A request can still be made and
 * cancelled; it waits. On purpose there is no environment switch: ending the hold is a reviewed change to this line.
 */
export const LEGAL_HOLD: boolean = true;

/** Test seam: the tests of the deletion itself run it as it will run after the hold. Production never passes it (test/guards.test.ts). */
export type LegalHoldSeam = { liftLegalHoldInTest?: true | undefined };
export const legallyHeld = (seam: LegalHoldSeam = {}): boolean => LEGAL_HOLD && seam.liftLegalHoldInTest !== true;
