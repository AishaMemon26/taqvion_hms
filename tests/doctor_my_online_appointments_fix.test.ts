import test from 'node:test';
import assert from 'node:assert/strict';
import {
  api,
  clearDbCache,
  createMemoryStorageAdapter,
  getDb,
  resetDbToSeed,
  setStorageAdapter,
} from '../src/api';
import { persistDb } from '../src/api/store';
import { resolveDoctorIdentity } from '../src/api/telemedicine';
import { formatDateDMY, formatTime12h, todayIST, toISTDateISO, toISTIso } from '../src/utils/format';
import { ForbiddenError } from '../src/types/common';

function setupFreshDb() {
  setStorageAdapter(createMemoryStorageAdapter());
  clearDbCache();
  const db = resetDbToSeed();
  const founder = db.users.find((u) => u.id === 'usr-founder-super');
  if (founder) founder.passwordDemo = 'TestFounder#2026!';
  return db;
}

test('IST (Asia/Kolkata) date/time helpers format 26-12-2026 09:15 AM accurately and handle UTC midnight boundary', () => {
  // 2026-12-25T20:00:00Z is 2026-12-26 01:30 AM IST
  const lateUtc = new Date('2026-12-25T20:00:00.000Z');
  assert.equal(todayIST(lateUtc), '2026-12-26');
  assert.equal(toISTDateISO('2026-12-25T20:00:00.000Z'), '2026-12-26');
  assert.equal(formatDateDMY('2026-12-26'), '26-12-2026');
  assert.equal(formatTime12h('09:15'), '09:15 AM');
  assert.equal(formatTime12h('00:05'), '12:05 AM');
  assert.equal(formatTime12h('12:30'), '12:30 PM');
  assert.equal(formatTime12h('16:20'), '04:20 PM');
  assert.equal(toISTIso('2026-12-26', '09:15'), '2026-12-26T03:45:00.000Z');
});

test('Reception 09:15 AM booking maps to doctor profile, targets reminder to doctor, and keeps reminder/list scope aligned', () => {
  const db = setupFreshDb();
  const admin = api.auth.login('admin@arogyacare.in', 'demo123');
  const rec = api.auth.login('reception@arogyacare.in', 'demo123');
  const doc1 = api.auth.login('doctor@arogyacare.in', 'demo123');

  // Ensure Dr. Kavita has a Saturday morning slot including 09:15 (2026-12-26 is Saturday)
  const existingSch = db.teleconsultSchedules.find(
    (s) => s.tenantId === 'ten-arogya' && s.doctorId === 'usr-arogya-doc1' && s.deletedAt === null
  );
  assert.ok(existingSch);
  api.telemedicine.upsertSchedule(admin, {
    scheduleId: existingSch.id,
    doctorId: 'usr-arogya-doc1',
    branchId: existingSch.branchId,
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    sessions: [{ label: 'Morning Tele-OPD', startTime: '09:00', endTime: '11:00' }],
    slotLengthMinutes: 15,
    maxSlotsPerSession: 8,
    feePaise: existingSch.feePaise,
    isActive: true,
  });

  // Reception books 2026-12-26 at 09:15
  const booked = api.telemedicine.bookTeleconsultation(rec, {
    patientId: 'pat-arogya-1',
    doctorId: 'usr-arogya-doc1',
    scheduledDate: '2026-12-26',
    slotTime: '09:15',
    chiefComplaint: 'Morning follow-up video consultation',
  });

  // Verify database persistence linkage
  const freshDb = getDb();
  const apt = freshDb.appointments.find((a) => a.id === booked.appointmentId && a.deletedAt === null);
  const tc = freshDb.teleconsultSessions.find((s) => s.id === booked.id && s.deletedAt === null);
  const notif = freshDb.teleconsultNotifications.find((n) => n.teleconsultId === booked.id && n.kind === 'reminder');

  assert.ok(apt);
  assert.ok(tc);
  assert.ok(notif);
  assert.equal(apt.doctorId, 'usr-arogya-doc1');
  assert.equal(tc.doctorId, 'usr-arogya-doc1');
  assert.equal(tc.scheduledDate, '2026-12-26');
  assert.equal(tc.slotTime, '09:15');
  assert.equal(notif.recipientUserId, 'usr-arogya-doc1');
  assert.equal(apt.branchId, tc.branchId);
  assert.equal(apt.hospitalId, tc.hospitalId);

  // Verify Doctor Panel workspace shows the booked appointment AND matching reminder
  const ws = api.telemedicine.getWorkspaceData(doc1);
  assert.equal(ws.doctorIdentity.resolved, true);
  assert.equal(ws.doctorIdentity.doctorUserId, 'usr-arogya-doc1');
  assert.ok(ws.sessions.some((s) => s.id === booked.id));
  assert.ok(ws.notifications.some((n) => n.teleconsultId === booked.id && n.kind === 'reminder'));
});

test('Three-doctor isolation ensures no cross-doctor appointment or reminder exposure and blocks unauthorized actions', () => {
  const db = setupFreshDb();
  const admin = api.auth.login('admin@arogyacare.in', 'demo123');
  const rec = api.auth.login('reception@arogyacare.in', 'demo123');
  const docA = api.auth.login('doctor@arogyacare.in', 'demo123');

  // Create Doctor B and Doctor C inside the same tenant/branch
  const roleDoc = db.roles.find((r) => r.tenantId === 'ten-arogya' && r.code === 'doctor');
  assert.ok(roleDoc);
  const ts = new Date().toISOString();

  const createDoctor = (id: string, email: string, fullName: string) => {
    db.users.push({
      id,
      tenantId: 'ten-arogya',
      email,
      fullName,
      mobile: '9825000000',
      designation: 'Consultant Physician',
      departmentName: 'General Medicine',
      isActive: true,
      isSuperAdmin: false,
      passwordDemo: 'demo123',
      createdAt: ts,
      createdBy: admin.userId,
      updatedAt: ts,
      updatedBy: admin.userId,
      version: 1,
      deletedAt: null,
    });
    db.memberships.push({
      id: `mem-${id}`,
      userId: id,
      tenantId: 'ten-arogya',
      hospitalId: 'hosp-arogya-1',
      branchId: 'br-ahm',
      allowedBranchIds: ['br-ahm'],
      roleIds: [roleDoc.id],
      departmentName: 'General Medicine',
      isActive: true,
      status: 'active',
      createdAt: ts,
      createdBy: admin.userId,
      updatedAt: ts,
      updatedBy: admin.userId,
      version: 1,
      deletedAt: null,
    });
    persistDb(db);
    api.telemedicine.upsertSchedule(admin, {
      doctorId: id,
      branchId: 'br-ahm',
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      sessions: [{ label: 'Morning', startTime: '09:00', endTime: '11:00' }],
      slotLengthMinutes: 15,
      maxSlotsPerSession: 8,
      feePaise: 50000,
      isActive: true,
    });
    return api.auth.login(email, 'demo123');
  };

  const docB = createDoctor('usr-test-doc-b', 'dr.b@arogyacare.in', 'Dr. Test B');
  const docC = createDoctor('usr-test-doc-c', 'dr.c@arogyacare.in', 'Dr. Test C');

  // Book Doctor A (09:15), Doctor B (09:30), Doctor C (09:45)
  const schA = db.teleconsultSchedules.find(
    (s) => s.tenantId === 'ten-arogya' && s.doctorId === 'usr-arogya-doc1' && s.deletedAt === null
  )!;
  api.telemedicine.upsertSchedule(admin, {
    scheduleId: schA.id,
    doctorId: 'usr-arogya-doc1',
    branchId: 'br-ahm',
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    sessions: [{ label: 'Morning', startTime: '09:00', endTime: '11:00' }],
    slotLengthMinutes: 15,
    maxSlotsPerSession: 8,
    feePaise: 50000,
    isActive: true,
  });

  const tcA = api.telemedicine.bookTeleconsultation(rec, {
    patientId: 'pat-arogya-1',
    doctorId: 'usr-arogya-doc1',
    scheduledDate: '2026-12-26',
    slotTime: '09:15',
    chiefComplaint: 'Patient for Doc A',
  });
  const tcB = api.telemedicine.bookTeleconsultation(rec, {
    patientId: 'pat-arogya-1',
    doctorId: 'usr-test-doc-b',
    scheduledDate: '2026-12-26',
    slotTime: '09:30',
    chiefComplaint: 'Patient for Doc B',
  });
  const tcC = api.telemedicine.bookTeleconsultation(rec, {
    patientId: 'pat-arogya-1',
    doctorId: 'usr-test-doc-c',
    scheduledDate: '2026-12-26',
    slotTime: '09:45',
    chiefComplaint: 'Patient for Doc C',
  });

  // Inject a phantom notification pointing to a different doctor's appointment
  const wsA = api.telemedicine.getWorkspaceData(docA);
  const wsB = api.telemedicine.getWorkspaceData(docB);
  const wsC = api.telemedicine.getWorkspaceData(docC);

  // Each doctor sees ONLY their own appointments AND only reminders for their own appointments
  assert.ok(wsA.sessions.some((s) => s.id === tcA.id));
  assert.ok(!wsA.sessions.some((s) => s.id === tcB.id || s.id === tcC.id));
  assert.ok(wsA.notifications.every((n) => wsA.sessions.some((s) => s.id === n.teleconsultId)));

  assert.deepEqual(wsB.sessions.map((s) => s.id), [tcB.id]);
  assert.deepEqual(wsB.notifications.map((n) => n.teleconsultId), [tcB.id]);

  assert.deepEqual(wsC.sessions.map((s) => s.id), [tcC.id]);
  assert.deepEqual(wsC.notifications.map((n) => n.teleconsultId), [tcC.id]);

  // Cross-doctor room access & status update must be blocked
  assert.throws(() => api.telemedicine.getRoomContext(docA, tcB.id), ForbiddenError);
  assert.throws(
    () => api.telemedicine.completeOrCloseSession(docB, tcA.id, { outcome: 'cancelled', reasonOrNotes: 'Wrong doc' }),
    ForbiddenError
  );
});

test('Live membership branch reconciliation handles stale allowedBranchIds safely without leaking revoked branches', () => {
  const db = setupFreshDb();
  const admin = api.auth.login('admin@arogyacare.in', 'demo123');
  const rec = api.auth.login('reception@arogyacare.in', 'demo123');
  const doc1 = api.auth.login('doctor@arogyacare.in', 'demo123');

  // Ensure Dr. Kavita is scheduled in br-srt (Surat)
  api.telemedicine.upsertSchedule(admin, {
    doctorId: 'usr-arogya-doc1',
    branchId: 'br-srt',
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    sessions: [{ label: 'Morning', startTime: '09:00', endTime: '11:00' }],
    slotLengthMinutes: 15,
    maxSlotsPerSession: 8,
    feePaise: 50000,
    isActive: true,
  });

  const adminSrt = { ...admin, branchId: 'br-srt', allowedBranchIds: ['br-ahm', 'br-srt'] };
  const bookedSrt = api.telemedicine.bookTeleconsultation(adminSrt, {
    patientId: 'pat-arogya-1',
    doctorId: 'usr-arogya-doc1',
    scheduledDate: '2026-12-26',
    slotTime: '09:15',
    chiefComplaint: 'Surat branch video consult',
  });

  // Case 1: Doctor has stale localStorage session missing 'br-srt', while live membership includes 'br-srt'
  const staleMissingBranchSession = { ...doc1, allowedBranchIds: ['br-ahm'] };
  const wsAfterAdd = api.telemedicine.getWorkspaceData(staleMissingBranchSession);
  assert.ok(wsAfterAdd.sessions.some((s) => s.id === bookedSrt.id));

  // Case 2: Admin revokes 'br-srt' from live membership, while doctor's localStorage session still lists 'br-srt'
  const mem = db.memberships.find((m) => m.userId === 'usr-arogya-doc1' && m.tenantId === 'ten-arogya')!;
  mem.allowedBranchIds = ['br-ahm'];
  persistDb(db);
  const staleExtraBranchSession = { ...doc1, allowedBranchIds: ['br-ahm', 'br-srt'] };
  const wsAfterRevoke = api.telemedicine.getWorkspaceData(staleExtraBranchSession);
  assert.ok(!wsAfterRevoke.sessions.some((s) => s.id === bookedSrt.id));
  assert.ok(!wsAfterRevoke.notifications.some((n) => n.teleconsultId === bookedSrt.id));
});

test('Unmapped doctor identity returns resolved: false with clear reason and never leaks appointments', () => {
  const db = setupFreshDb();
  const doc1 = api.auth.login('doctor@arogyacare.in', 'demo123');
  const brokenSession = { ...doc1, userId: 'usr-nonexistent-doc' };

  const identity = resolveDoctorIdentity(db, brokenSession);
  assert.equal(identity.resolved, false);
  assert.equal(identity.isDoctorView, true);
  assert.ok(identity.reason && identity.reason.length > 0);

  const ws = api.telemedicine.getWorkspaceData(brokenSession);
  assert.equal(ws.doctorIdentity.resolved, false);
  assert.equal(ws.sessions.length, 0);
  assert.equal(ws.notifications.length, 0);
});

test('Digital Waiting Room teleconsultation entry creates linked TeleconsultSession visible in My Online Appointments', () => {
  setupFreshDb();
  const rec = api.auth.login('reception@arogyacare.in', 'demo123');
  const doc1 = api.auth.login('doctor@arogyacare.in', 'demo123');

  const added = api.waitingRoom.addPatientToQueue(rec, {
    patientId: 'pat-arogya-1',
    doctorId: 'usr-arogya-doc1',
    appointmentDate: '2026-12-28',
    slotTime: '09:15',
    appointmentType: 'teleconsultation',
    chiefComplaint: 'Online consult via waiting room',
    autoCheckIn: false,
  });

  const ws = api.telemedicine.getWorkspaceData(doc1);
  const linked = ws.sessions.find((s) => s.appointmentId === added.appointment.id);
  assert.ok(linked);
  assert.equal(linked.doctorId, 'usr-arogya-doc1');
  assert.equal(linked.scheduledDate, '2026-12-28');
  assert.equal(linked.slotTime, '09:15');
  assert.equal(linked.status, 'booked');
  assert.ok(ws.notifications.some((n) => n.teleconsultId === linked.id && n.kind === 'reminder'));
});
