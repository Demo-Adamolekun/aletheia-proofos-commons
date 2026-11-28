// Plain-language explanations of gate checks and reason codes. Codes stay visible (small) for auditors.
// Labels are English/Spanish (v20): helpers read the current UI language via getLang() and fall
// back to English for unknown codes. The EN tables below are unchanged from v19.

import { getLang } from "./i18n";

export const CHECK_LABELS: Record<string, string> = {
  snapshot: "Evaluation input",
  "policy.active": "Release policy in force",
  "policy.integrity": "Policy unaltered",
  "policy.rule": "Policy covers this action",
  "matter.state": "Matter open",
  "action.state": "Ready to release",
  "requester.authority": "Your authority",
  approvals: "Approvals",
  consent: "Client consent",
  redaction: "Redaction review",
  recipient: "Recipient allowed",
  engine: "Authorization check",
};

const CHECK_LABELS_ES: Record<string, string> = {
  snapshot: "Entrada de evaluación",
  "policy.active": "Política de entrega en vigor",
  "policy.integrity": "Política sin alterar",
  "policy.rule": "La política cubre esta acción",
  "matter.state": "Caso abierto",
  "action.state": "Lista para entregar",
  "requester.authority": "Su autoridad",
  approvals: "Aprobaciones",
  consent: "Consentimiento del cliente",
  redaction: "Revisión de redacción",
  recipient: "Destinatario permitido",
  engine: "Comprobación de autorización",
};

export const REASONS: Record<string, string> = {
  OK: "Satisfied.",
  SNAPSHOT_UNSUPPORTED: "The authorization check could not read its input. Nothing was released.",
  POLICY_EVALUATION_ERROR: "The authorization check could not complete. Nothing was released.",
  INCOMPLETE_EVALUATION: "The authorization check did not complete. Nothing was released.",
  POLICY_NOT_ACTIVE: "No release policy is in force.",
  POLICY_INTEGRITY_FAILURE: "The stored release policy failed its integrity check. Ask an administrator.",
  ACTION_TYPE_NOT_PERMITTED: "The release policy does not allow this kind of action.",
  POLICY_RULE_INVALID: "The policy rule for this action is invalid.",
  MATTER_NOT_OPEN: "The matter is closed.",
  ACTION_PAYLOAD_INTEGRITY_FAILURE: "The stored document no longer matches what was reviewed.",
  ALREADY_EXECUTED: "This action has already been released.",
  ACTION_NOT_SUBMITTED: "Submit the draft for approval first.",
  ACTION_STATE_INVALID: "This action can no longer be released.",
  DISPATCH_STATE_INVALID: "The delivery is no longer in a state that can be sent.",
  REQUESTER_INACTIVE: "The requesting account is disabled.",
  REQUESTER_NOT_AUTHORIZED: "Your role cannot release this kind of action under the policy.",
  APPROVAL_MISSING: "No reviewer has approved this version yet.",
  APPROVAL_REJECTED: "A reviewer rejected this version. The rejection stands until that reviewer withdraws it or the action is revised.",
  APPROVAL_REVOKED: "The approval was withdrawn.",
  APPROVAL_STALE: "The approval was for an earlier version of this action.",
  APPROVAL_POLICY_VERSION_MISMATCH: "The approval was given under an earlier policy version. It must be approved again.",
  APPROVAL_EXPIRED: "The approval has expired. The reviewer can withdraw it and approve again.",
  APPROVAL_PREDATES_POLICY_ACTIVATION: "The approval was given before the current release policy took effect. It must be approved again.",
  APPROVAL_NOT_YET_VALID: "The approval is dated in the future.",
  APPROVER_INACTIVE: "The approving reviewer's account is disabled.",
  APPROVER_NOT_AUTHORIZED: "The approving person no longer holds an approver role.",
  APPROVAL_SELF_APPROVAL: "The person who proposed the action cannot approve it.",
  APPROVAL_INTEGRITY_FAILURE: "An approval or rejection record failed its integrity check, so nothing can be released until it is investigated.",
  APPROVAL_WRONG_ACTION: "An approval belongs to a different action.",
  INSUFFICIENT_VALID_APPROVALS: "More approvals from different reviewers are needed.",
  CONSENT_MISSING: "No client consent is on file for this release.",
  CONSENT_REVOKED: "The client withdrew consent.",
  CONSENT_EXPIRED: "The client's consent has expired.",
  CONSENT_NOT_YET_VALID: "The consent's start date is in the future.",
  CONSENT_SCOPE_MISMATCH: "The consent on file does not cover this kind of release.",
  CONSENT_RECIPIENT_MISMATCH: "The consent on file names a different recipient.",
  CONSENT_INTEGRITY_FAILURE: "A consent record failed its integrity check.",
  CONSENT_WRONG_MATTER: "A consent record belongs to another matter.",
  CONSENT_NOT_VALID: "No consent on file is valid for this release.",
  REDACTION_BLOCKING_FINDINGS: "The document contains information the policy never allows to be released, such as a Social Security number. Redact it first.",
  REDACTION_REVIEW_MISSING: "A reviewer has not completed the redaction review.",
  REDACTION_REVIEW_STALE: "The redaction review was for an earlier version.",
  REDACTION_FINDINGS_UNACKNOWLEDGED: "The redaction review did not account for every flagged item.",
  REDACTION_CHANGES_REQUIRED: "The redaction reviewer asked for changes.",
  REDACTION_SELF_REVIEW: "The proposer cannot perform the redaction review.",
  REDACTION_REVIEWER_NOT_AUTHORIZED: "The redaction reviewer does not hold a permitted role.",
  REDACTION_REVIEWER_INACTIVE: "The redaction reviewer's account is disabled.",
  REDACTION_REVIEW_INTEGRITY_FAILURE: "A redaction review record failed its integrity check.",
  REDACTION_REVIEW_WRONG_ACTION: "A redaction review belongs to a different action.",
  REDACTION_REVIEW_NOT_VALID: "No redaction review on file is valid for this version.",
  RECIPIENT_NOT_PERMITTED: "The policy does not allow this kind of recipient for this action.",
  DISPATCH_GATE_DENIED: "Authorization no longer held at the moment of sending, so nothing was sent.",
  DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS:
    "Authorization no longer held when sending was retried, so no further attempt was made. An earlier attempt was not confirmed, so the recipient may have received the document.",
};

const REASONS_ES: Record<string, string> = {
  OK: "Cumplido.",
  SNAPSHOT_UNSUPPORTED: "La comprobación de autorización no pudo leer su entrada. No se entregó nada.",
  POLICY_EVALUATION_ERROR: "La comprobación de autorización no pudo completarse. No se entregó nada.",
  INCOMPLETE_EVALUATION: "La comprobación de autorización no se completó. No se entregó nada.",
  POLICY_NOT_ACTIVE: "No hay ninguna política de entrega en vigor.",
  POLICY_INTEGRITY_FAILURE: "La política de entrega almacenada no pasó su comprobación de integridad. Pregunte a un administrador.",
  ACTION_TYPE_NOT_PERMITTED: "La política de entrega no permite este tipo de acción.",
  POLICY_RULE_INVALID: "La regla de política para esta acción no es válida.",
  MATTER_NOT_OPEN: "El caso está cerrado.",
  ACTION_PAYLOAD_INTEGRITY_FAILURE: "El documento almacenado ya no coincide con lo revisado.",
  ALREADY_EXECUTED: "Esta acción ya se entregó.",
  ACTION_NOT_SUBMITTED: "Envíe primero el borrador para aprobación.",
  ACTION_STATE_INVALID: "Esta acción ya no se puede entregar.",
  DISPATCH_STATE_INVALID: "La entrega ya no está en un estado que permita enviarla.",
  REQUESTER_INACTIVE: "La cuenta solicitante está desactivada.",
  REQUESTER_NOT_AUTHORIZED: "Su rol no puede entregar este tipo de acción según la política.",
  APPROVAL_MISSING: "Ningún revisor ha aprobado aún esta versión.",
  APPROVAL_REJECTED: "Un revisor rechazó esta versión. El rechazo se mantiene hasta que ese revisor lo retire o se revise la acción.",
  APPROVAL_REVOKED: "La aprobación fue retirada.",
  APPROVAL_STALE: "La aprobación era para una versión anterior de esta acción.",
  APPROVAL_POLICY_VERSION_MISMATCH: "La aprobación se dio con una versión anterior de la política. Debe aprobarse de nuevo.",
  APPROVAL_EXPIRED: "La aprobación ha caducado. El revisor puede retirarla y aprobar de nuevo.",
  APPROVAL_PREDATES_POLICY_ACTIVATION: "La aprobación se dio antes de que entrara en vigor la política actual. Debe aprobarse de nuevo.",
  APPROVAL_NOT_YET_VALID: "La aprobación tiene fecha futura.",
  APPROVER_INACTIVE: "La cuenta del revisor que aprobó está desactivada.",
  APPROVER_NOT_AUTHORIZED: "La persona que aprobó ya no tiene un rol de aprobador.",
  APPROVAL_SELF_APPROVAL: "La persona que propuso la acción no puede aprobarla.",
  APPROVAL_INTEGRITY_FAILURE: "Un registro de aprobación o rechazo no pasó su comprobación de integridad, así que no se puede entregar nada hasta investigarlo.",
  APPROVAL_WRONG_ACTION: "Una aprobación pertenece a otra acción.",
  INSUFFICIENT_VALID_APPROVALS: "Se necesitan más aprobaciones de distintos revisores.",
  CONSENT_MISSING: "No hay consentimiento del cliente registrado para esta entrega.",
  CONSENT_REVOKED: "El cliente retiró su consentimiento.",
  CONSENT_EXPIRED: "El consentimiento del cliente ha caducado.",
  CONSENT_NOT_YET_VALID: "La fecha de inicio del consentimiento es futura.",
  CONSENT_SCOPE_MISMATCH: "El consentimiento registrado no cubre este tipo de entrega.",
  CONSENT_RECIPIENT_MISMATCH: "El consentimiento registrado nombra a otro destinatario.",
  CONSENT_INTEGRITY_FAILURE: "Un registro de consentimiento no pasó su comprobación de integridad.",
  CONSENT_WRONG_MATTER: "Un registro de consentimiento pertenece a otro caso.",
  CONSENT_NOT_VALID: "Ningún consentimiento registrado es válido para esta entrega.",
  REDACTION_BLOCKING_FINDINGS: "El documento contiene información que la política nunca permite entregar, como un número de Seguridad Social. Ocúltela primero.",
  REDACTION_REVIEW_MISSING: "Un revisor no ha completado la revisión de redacción.",
  REDACTION_REVIEW_STALE: "La revisión de redacción era para una versión anterior.",
  REDACTION_FINDINGS_UNACKNOWLEDGED: "La revisión de redacción no tuvo en cuenta todos los elementos señalados.",
  REDACTION_CHANGES_REQUIRED: "El revisor de redacción pidió cambios.",
  REDACTION_SELF_REVIEW: "El proponente no puede realizar la revisión de redacción.",
  REDACTION_REVIEWER_NOT_AUTHORIZED: "El revisor de redacción no tiene un rol permitido.",
  REDACTION_REVIEWER_INACTIVE: "La cuenta del revisor de redacción está desactivada.",
  REDACTION_REVIEW_INTEGRITY_FAILURE: "Un registro de revisión de redacción no pasó su comprobación de integridad.",
  REDACTION_REVIEW_WRONG_ACTION: "Una revisión de redacción pertenece a otra acción.",
  REDACTION_REVIEW_NOT_VALID: "Ninguna revisión de redacción registrada es válida para esta versión.",
  RECIPIENT_NOT_PERMITTED: "La política no permite este tipo de destinatario para esta acción.",
  DISPATCH_GATE_DENIED: "La autorización ya no se mantenía en el momento del envío, así que no se envió nada.",
  DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS:
    "La autorización ya no se mantenía al reintentar el envío, así que no se hizo ningún otro intento. Un intento anterior no fue confirmado, así que es posible que el destinatario haya recibido el documento.",
};

/** Language-aware reason text (falls back to the code itself). */
export const reason = (code: string): string => (getLang() === "es" ? (REASONS_ES[code] ?? REASONS[code] ?? code) : (REASONS[code] ?? code));

/** Language-aware gate-check label. */
export const checkLabel = (id: string): string => (getLang() === "es" ? (CHECK_LABELS_ES[id] ?? CHECK_LABELS[id] ?? id) : (CHECK_LABELS[id] ?? id));

export const ACTION_LABELS: Record<string, string> = {
  send_client_notice: "Letter to client",
  release_records_to_third_party: "Release records to a third party",
  submit_agency_filing: "Filing with an agency",
};

const ACTION_LABELS_ES: Record<string, string> = {
  send_client_notice: "Carta al cliente",
  release_records_to_third_party: "Entrega de registros a un tercero",
  submit_agency_filing: "Presentación ante una agencia",
};

export const actionLabel = (type: string): string => (getLang() === "es" ? (ACTION_LABELS_ES[type] ?? ACTION_LABELS[type] ?? type) : (ACTION_LABELS[type] ?? type));

export const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Awaiting approval",
  executed: "Released, sending",
  delivered: "Delivered",
  halted: "Halted",
  failed: "Delivery not confirmed",
  cancelled: "Cancelled",
  open: "Open",
  closed: "Closed",
};

const STATUS_LABELS_ES: Record<string, string> = {
  draft: "Borrador",
  submitted: "Esperando aprobación",
  executed: "Entregado, enviando",
  delivered: "Entregado",
  halted: "Detenido",
  failed: "Entrega no confirmada",
  cancelled: "Cancelado",
  open: "Abierto",
  closed: "Cerrado",
};

export const statusLabel = (value: string): string => (getLang() === "es" ? (STATUS_LABELS_ES[value] ?? STATUS_LABELS[value] ?? value) : (STATUS_LABELS[value] ?? value));

export const ORIGIN_LABELS: Record<string, string> = {
  api: "made in the app",
  admin: "made through the administrator route",
  "scheduled-job": "made by a scheduled release",
  dispatcher: "made by the dispatcher",
};

const ORIGIN_LABELS_ES: Record<string, string> = {
  api: "hecha en la aplicación",
  admin: "hecha por la ruta del administrador",
  "scheduled-job": "hecha por una entrega programada",
  dispatcher: "hecha por el distribuidor",
};

export const originLabel = (origin: string): string => (getLang() === "es" ? (ORIGIN_LABELS_ES[origin] ?? ORIGIN_LABELS[origin] ?? origin) : (ORIGIN_LABELS[origin] ?? origin));

export const ROLE_LABELS: Record<string, string> = { admin: "Administrator", caseworker: "Caseworker", reviewer: "Reviewer", auditor: "Auditor" };
const ROLE_LABELS_ES: Record<string, string> = { admin: "Administrador", caseworker: "Trabajador de casos", reviewer: "Revisor", auditor: "Auditor" };
export const roleLabel = (role: string): string => (getLang() === "es" ? (ROLE_LABELS_ES[role] ?? ROLE_LABELS[role] ?? role) : (ROLE_LABELS[role] ?? role));

export const CATEGORY_LABELS: Record<string, string> = {
  housing: "Housing",
  public_benefits: "Public benefits",
  immigration: "Immigration",
  consumer: "Consumer",
  family: "Family",
  employment: "Employment",
  licensing: "Licensing",
  other: "Other",
};
const CATEGORY_LABELS_ES: Record<string, string> = {
  housing: "Vivienda",
  public_benefits: "Prestaciones públicas",
  immigration: "Inmigración",
  consumer: "Consumo",
  family: "Familia",
  employment: "Empleo",
  licensing: "Licencias",
  other: "Otra",
};
export const categoryLabel = (category: string): string => (getLang() === "es" ? (CATEGORY_LABELS_ES[category] ?? CATEGORY_LABELS[category] ?? category) : (CATEGORY_LABELS[category] ?? category));

export const RECIPIENT_LABELS: Record<string, string> = { client: "Client", third_party: "Third party", agency: "Agency" };
const RECIPIENT_LABELS_ES: Record<string, string> = { client: "Cliente", third_party: "Tercero", agency: "Agencia" };
export const recipientLabel = (kind: string): string => (getLang() === "es" ? (RECIPIENT_LABELS_ES[kind] ?? RECIPIENT_LABELS[kind] ?? kind) : (RECIPIENT_LABELS[kind] ?? kind));

export const FINDING_LABELS: Record<string, string> = {
  ssn: "Social Security number",
  payment_card: "Payment card number",
  bank_account: "Bank account number",
  alien_number: "A-number",
  date_of_birth: "Date of birth",
  phone: "Phone number",
  email: "Email address",
};
const FINDING_LABELS_ES: Record<string, string> = {
  ssn: "Número de Seguridad Social",
  payment_card: "Número de tarjeta de pago",
  bank_account: "Número de cuenta bancaria",
  alien_number: "Número A",
  date_of_birth: "Fecha de nacimiento",
  phone: "Número de teléfono",
  email: "Correo electrónico",
};
export const findingLabel = (category: string): string => (getLang() === "es" ? (FINDING_LABELS_ES[category] ?? FINDING_LABELS[category] ?? category) : (FINDING_LABELS[category] ?? category));

export function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(getLang() === "es" ? "es" : undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
