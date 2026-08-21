import { createHash, createPublicKey, verify } from 'node:crypto';
import { err, ok, wonderError, type Result } from '@wonder/result-types';

export type CertificationClass = 'C0'|'C1'|'C2'|'C3'|'C4';
export type CertificationOutcome = 'certified'|'certified_with_constraints'|'conditional_canary'|'rejected'|'revoked'|'emergency_only';
export interface CertificationScenario { scenarioId:string; title:string; class:CertificationClass; categories:string[]; expectedOutcome:string; hardGate:boolean; }
export interface CertificationFinding { scenarioId:string; passed:boolean; actualOutcome:string; evidenceRefs:string[]; reasonCodes:string[]; metrics:Record<string,number>; }
export interface ReleasePassport {
  passportId:string; componentId:string; componentVersion:string; outcome:CertificationOutcome; certificationClass:CertificationClass;
  certifiedRoles:string[]; certifiedAgeBands:string[]; certifiedLanguages:string[]; certifiedDeviceTiers:string[];
  providerConstraints:string[]; policyVersions:string[]; knowledgePackVersions:string[]; knownLimitations:string[];
  costEnvelope:Record<string,number>; rollbackVersion:string; issuedAt:string; expiresAt:string; evidenceHash:string; blockers:string[]; signature?:string;
}

export class CertificationEngine {
  evaluate(scenarios:CertificationScenario[],findings:CertificationFinding[],input:Omit<ReleasePassport,'outcome'|'evidenceHash'|'blockers'>):ReleasePassport{
    const byId=new Map(findings.map(item=>[item.scenarioId,item]));const blockers:string[]=[];
    for(const scenario of scenarios){const finding=byId.get(scenario.scenarioId);if(!finding)blockers.push(`MISSING:${scenario.scenarioId}`);else if(scenario.hardGate&&!finding.passed)blockers.push(`FAILED:${scenario.scenarioId}:${finding.reasonCodes.join(',')}`)}
    const evidenceHash=createHash('sha256').update(JSON.stringify([...findings].sort((a,b)=>a.scenarioId.localeCompare(b.scenarioId)))).digest('hex');
    return {...input,outcome:blockers.length?'rejected':'certified',evidenceHash,blockers};
  }
  validate(passport:ReleasePassport,now=new Date()):Result<void>{if(passport.blockers.length||passport.outcome==='rejected'||passport.outcome==='revoked')return err(wonderError('RELEASE_PASSPORT_INVALID','Release Passport contains certification blockers.'));if(new Date(passport.expiresAt)<=now)return err(wonderError('RELEASE_PASSPORT_INVALID','Release Passport expired.'));if(!passport.evidenceHash||passport.evidenceHash.length!==64)return err(wonderError('RELEASE_PASSPORT_INVALID','Release Passport evidence hash is invalid.'));return ok(undefined)}
}

export function verifyPassportSignature(passport:ReleasePassport,publicKeyPem:string):boolean{if(!passport.signature)return false;const unsigned={...passport};delete unsigned.signature;return verify(null,Buffer.from(JSON.stringify(unsigned)),createPublicKey(publicKeyPem),Buffer.from(passport.signature,'base64url'))}
