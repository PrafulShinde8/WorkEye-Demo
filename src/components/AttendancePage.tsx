// import React, { useEffect, useMemo, useState } from 'react';
// import { useNavigate } from 'react-router-dom';
// import { AttendanceDetailView } from './AttendanceDetailView';

// type MemberAttendance = {
//   id: number;
//   name: string;
//   email: string;
//   position?: string;
//   status: 'active' | 'idle' | 'offline';
//   is_punched_in?: boolean;
//   punch_in_time?: string | number | null;
//   punch_out_time?: string | number | null;
//   today_hours?: number;
//   last_activity?: string | number | null; // optional field used by dashboard logic
// };

// // parse timestamps (seconds/ms/ISO) at module scope so helpers can reuse it
// const parseDate = (val: string | number | null): Date | null => {
//   if (val === undefined || val === null) return null;
//   const s = String(val).trim();
//   if (/^\d+$/.test(s)) {
//     const n = Number(s);
//     return new Date(n < 1e12 ? n * 1000 : n);
//   }
//   const d = new Date(s);
//   return isNaN(d.getTime()) ? null : d;
// };

// // Mirror dashboard activity rules: recent activity within thresholds => treat as active/idle
// const isRecentlyActive = (m: MemberAttendance) => {
//   const last = parseDate((m as any).last_activity ?? m.punch_in_time ?? null);
//   if (!last) return false;
//   const ageMs = Date.now() - last.getTime();
//   // copy a conservative set of thresholds: active < 5m, idle < 30m
//   if (ageMs < 5 * 60 * 1000) return true;       // active
//   if (ageMs < 30 * 60 * 1000) return true;      // idle -> still considered recently active
//   return false;
// };

// export function AttendancePage() {
//   const navigate = useNavigate();

//   const [membersData, setMembersData] = useState<MemberAttendance[]>([]);
//   const [loading, setLoading] = useState(false);
//   const [error, setError] = useState<string | null>(null);
//   const [searchQuery, setSearchQuery] = useState('');
//   const [selectedMember, setSelectedMember] = useState<{ id: number; name: string } | null>(null);

//   // map memberId -> local fixed punch-in timestamp (ms) created on transition
//   const [localPunchInMap, setLocalPunchInMap] = useState<Record<number, number>>({});

//   // update tick so UI can refresh when necessary (we don't use it to make all rows a clock)
//   const [, setNowTick] = useState(0);
//   useEffect(() => {
//     const t = setInterval(() => setNowTick(n => n + 1), 60 * 1000);
//     return () => clearInterval(t);
//   }, []);

//   // --- helpers ---
//   const formatTime = (val: string | number | null) => {
//     const d = parseDate(val);
//     if (!d) return 'N/A';
//     return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
//   };

//   const formatHours = (hours = 0) => {
//     const h = Math.floor(hours);
//     const m = Math.round((hours - h) * 60);
//     return `${h}h ${m}m`;
//   };

//   const getStatusBadge = (status: string) => {
//     if (status === 'active') return 'inline-flex items-center px-3 py-1 rounded-full bg-green-100 text-green-700 text-xs';
//     if (status === 'idle') return 'inline-flex items-center px-3 py-1 rounded-full bg-yellow-100 text-yellow-700 text-xs';
//     return 'inline-flex items-center px-3 py-1 rounded-full bg-red-100 text-red-700 text-xs';
//   };

//   // determine if a member is genuinely punched-in (protects against spurious server flags)
//   const isActuallyPunchedIn = (m: MemberAttendance): boolean => {
//     if (!m.is_punched_in) return false;
//     if (m.punch_in_time) {
//       const pd = parseDate(m.punch_in_time);
//       if (pd && pd.getTime() <= Date.now()) return true;
//     }
//     // also accept "recently active" using the same thresholds the dashboard uses
//     if (isRecentlyActive(m)) return true;
//     return m.status === 'active' || m.status === 'idle';
//   };

//   // fetch attendance members and maintain localPunchInMap only on transitions
//   const loadAttendanceData = async () => {
//     setLoading(true);
//     setError(null);
//     try {
//       const res = await fetch(`${import.meta.env.VITE_API_URL || 'https://workeye-render-demo-backend.onrender.com'}/api/attendance/members`, {
//         headers: {
//           Authorization: `Bearer ${localStorage.getItem('authToken')}`,
//           'Content-Type': 'application/json'
//         }
//       });
//       if (!res.ok) throw new Error('Failed to fetch');
//       const payload = await res.json();
//       const incoming = Array.isArray(payload?.members) ? payload.members as MemberAttendance[] : [];
//       console.debug('attendance incoming (first 20):', incoming.slice(0, 20));

//       // snapshot previous members for transition detection
//       const prevMap = membersData.reduce<Record<number, MemberAttendance>>((acc, m) => {
//         acc[m.id] = m; return acc;
//       }, {});

//       // attach incoming
//       setMembersData(incoming);

//       // maintain local punch-in timestamps:
//       const RECENT_MS = 2 * 60 * 1000; // 2 minutes server fresh window
//       setLocalPunchInMap(prev => {
//         const next = { ...prev };
//         const initialLoad = Object.keys(prevMap).length === 0;

//         if (initialLoad) {
//           // on first load don't create local timestamps; just clean up non-punched entries
//           incoming.forEach(m => { if (!m.is_punched_in && next[m.id]) delete next[m.id]; });
//           return next;
//         }

//         incoming.forEach(m => {
//           const prev = prevMap[m.id];
//           // basic sanity: treat a row as legitimately punched in only if server indicates time or status is active/idle
//           const looksLegit = Boolean(m.punch_in_time) || m.status === 'active' || m.status === 'idle';

//           if (m.is_punched_in) {
//             if (!looksLegit || !isActuallyPunchedIn(m)) {
//               // ignore suspicious flag
//               if (next[m.id]) delete next[m.id];
//               return;
//             }

//             // if server gave a parsable punch_in_time and it's recent, prefer server and clear local override
//             if (m.punch_in_time) {
//               const pd = parseDate(m.punch_in_time);
//               if (pd && (Date.now() - pd.getTime()) <= RECENT_MS) {
//                 if (next[m.id]) delete next[m.id];
//                 return;
//               }
//             }

//             // create a local fixed timestamp only when we detect a real transition (prev existed and was not punched)
//             if (prev && !isActuallyPunchedIn(prev) && !next[m.id]) {
//               next[m.id] = Date.now();
//             }
//           } else {
//             // not punched in now -> remove any local override
//             if (next[m.id]) delete next[m.id];
//           }
//         });
//         return next;
//       });

//     } catch (err: any) {
//       setError(err?.message || 'Failed to load attendance');
//       setMembersData([]);
//     } finally {
//       setLoading(false);
//     }
//   };

//   useEffect(() => {
//     loadAttendanceData();
//     const id = setInterval(loadAttendanceData, 30 * 1000); // refresh every 30s
//     return () => clearInterval(id);
//     // eslint-disable-next-line react-hooks/exhaustive-deps
//   }, []);

//   const getPunchInDisplay = (m: MemberAttendance) => {
//     // prefer server time when present and parsable
//     if (m.is_punched_in) {
//       if (m.punch_in_time) {
//         const pd = parseDate(m.punch_in_time);
//         if (pd) return formatTime(m.punch_in_time);
//       }
//       if (localPunchInMap[m.id]) {
//         return new Date(localPunchInMap[m.id]).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
//       }
//       return 'Pending';
//     } else {
//       // not punched in: show server recorded punch_in_time only if not extremely recent (avoid clock artifact)
//       if (m.punch_in_time) {
//         const pd = parseDate(m.punch_in_time);
//         if (pd && Math.abs(Date.now() - pd.getTime()) > 60 * 1000) {
//           return formatTime(m.punch_in_time);
//         }
//       }
//       return 'N/A';
//     }
//   };

//   const filteredMembers = useMemo(() => {
//     const q = searchQuery.trim().toLowerCase();
//     if (!q) return membersData;
//     return membersData.filter(m =>
//       m.name.toLowerCase().includes(q) ||
//       m.email.toLowerCase().includes(q) ||
//       (m.position || '').toLowerCase().includes(q)
//     );
//   }, [membersData, searchQuery]);

//   const stats = useMemo(() => ({
//     totalMembers: membersData.length,
//     punchedIn: membersData.filter(m => m.is_punched_in).length,
//     punchedOut: membersData.filter(m => !!m.punch_out_time).length,
//     active: membersData.filter(m => m.status === 'active').length,
//     idle: membersData.filter(m => m.status === 'idle').length,
//     offline: membersData.filter(m => m.status === 'offline').length
//   }), [membersData]);

//   // mark a member as punched-in locally (fixed timestamp) so UI updates immediately
//   const markLocalPunchIn = (memberId: number, timestampMs = Date.now()) => {
//     setLocalPunchInMap(prev => ({ ...prev, [memberId]: timestampMs }));
//     setMembersData(prev => prev.map(m => m.id === memberId ? { ...m, is_punched_in: true, punch_in_time: timestampMs } : m));
//   };

//   // Listen for global punch-in events (dispatched by AttendanceDetailView)
//   useEffect(() => {
//     const handler = (e: any) => {
//       const { memberId, timestamp } = e?.detail || {};
//       if (!memberId) return;
//       const ms = typeof timestamp === 'number' ? timestamp : (parseDate(timestamp)?.getTime() ?? Date.now());
//       markLocalPunchIn(memberId, ms);
//       loadAttendanceData(); // fetch authoritative server value
//     };
//     window.addEventListener('workeye:punch-in', handler as EventListener);
//     return () => window.removeEventListener('workeye:punch-in', handler as EventListener);
//   // eslint-disable-next-line react-hooks/exhaustive-deps
//   }, []);

//   return (
//     <div className="p-6">
//       <div className="mb-4 flex items-center justify-between">
//         <div>
//           <h2 className="text-xl font-semibold">Attendance Records</h2>
//           <div className="text-sm text-gray-500">{stats.totalMembers} members</div>
//         </div>

//         <div className="flex items-center gap-2">
//           <input
//             placeholder="Search..."
//             value={searchQuery}
//             onChange={(e) => setSearchQuery(e.target.value)}
//             className="px-3 py-2 border rounded"
//           />
//           <button onClick={loadAttendanceData} title="Refresh" className="px-3 py-2 border rounded">
//             Refresh
//           </button>
//         </div>
//       </div>

//       <div className="overflow-x-auto bg-white rounded shadow">
//         <table className="w-full text-left">
//           <thead className="text-sm text-gray-600">
//             <tr>
//               <th className="p-3">Member</th>
//               <th className="p-3">Position</th>
//               <th className="p-3">Status</th>
//               <th className="p-3">Punch In</th>
//               <th className="p-3">Punch Out</th>
//               <th className="p-3">Hours</th>
//               <th className="p-3">Actions</th>
//             </tr>
//           </thead>
//           <tbody>
//             {filteredMembers.map(m => (
//               <tr key={m.id} className="border-t">
//                 <td className="p-3">
//                   <div className="font-medium">{m.name}</div>
//                   <div className="text-xs text-gray-500">{m.email}</div>
//                 </td>
//                 <td className="p-3">{m.position || '-'}</td>
//                 <td className="p-3"><span className={getStatusBadge(m.status)}>{m.status}</span></td>
//                 <td className="p-3">{getPunchInDisplay(m)}</td>
//                 <td className="p-3">{m.punch_out_time ? formatTime(m.punch_out_time) : 'N/A'}</td>
//                 <td className="p-3">{formatHours(m.today_hours)}</td>
//                 <td className="p-3">
//                   <button onClick={() => setSelectedMember({ id: m.id, name: m.name })} className="px-2 py-1 border rounded">
//                     View
//                   </button>
//                 </td>
//               </tr>
//             ))}
//             {filteredMembers.length === 0 && (
//               <tr>
//                 <td colSpan={7} className="p-4 text-center text-gray-500">No members found</td>
//               </tr>
//             )}
//           </tbody>
//         </table>
//       </div>

//       {selectedMember && (
//         <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-40 z-50">
//           <div className="bg-white p-6 rounded shadow-md w-[720px] max-w-full">
//             <div className="flex justify-between items-center mb-4">
//               <h3 className="text-lg font-semibold">Member: {selectedMember.name}</h3>
//               <button onClick={() => setSelectedMember(null)} className="px-3 py-1 border rounded">Close</button>
//             </div>
//             <AttendanceDetailView
//               member={selectedMember}
//               onBack={() => setSelectedMember(null)}
//               onPunchIn={(id, ts) => {
//                 const ms = ts ? (typeof ts === 'number' ? ts : (parseDate(ts)?.getTime() ?? Date.now())) : Date.now();
//                 markLocalPunchIn(id, ms);
//                 loadAttendanceData();
//               }}
//             />
//           </div>
//         </div>
//       )}
//     </div>
//   );
// }

// export default AttendancePage;



// UPDATED: 2026-01-22 12:34 IST - Neumorphic design system
import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Users, 
  LogIn, 
  LogOut, 
  Activity, 
  Moon, 
  Power, 
  RefreshCw,
  Clock,
  Zap,
  AlertCircle,
  Search,
  Eye
} from 'lucide-react';
import { AttendanceDetailView } from './AttendanceDetailView';

interface MemberAttendance {
  id: number;
  name: string;
  email: string;
  position?: string;
  department?: string;
  status: 'active' | 'idle' | 'offline';
  is_punched_in: boolean;
  punch_in_time: string | null;
  punch_out_time: string | null;
  today_hours: number;
}

export function AttendancePage() {
  const navigate = useNavigate();
  const [membersData, setMembersData] = useState<MemberAttendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMember, setSelectedMember] = useState<{ id: number; name: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    loadAttendanceData();
    const interval = setInterval(loadAttendanceData, 30000);
    return () => clearInterval(interval);
  }, []);

  const loadAttendanceData = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_URL || 'https://workeye-render-demo-backend.onrender.com'}/api/attendance/members`,
        {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
            'Content-Type': 'application/json'
          }
        }
      );

      if (!response.ok) throw new Error('Failed to fetch attendance data');

      const data = await response.json();
      setMembersData(data.success && data.members ? data.members : []);
    } catch (err: any) {
      console.error('Error loading attendance:', err);
      setError(err.message || 'Failed to load attendance data');
      setMembersData([]);
    } finally {
      setLoading(false);
    }
  };

  const stats = {
    totalMembers: membersData.length,
    punchedIn: membersData.filter(m => m.is_punched_in).length,
    punchedOut: membersData.filter(m => !m.is_punched_in && m.punch_in_time).length,
    active: membersData.filter(m => m.status === 'active').length,
    idle: membersData.filter(m => m.status === 'idle').length,
    offline: membersData.filter(m => m.status === 'offline').length,
  };

  const filteredMembers = membersData.filter(member =>
    member.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    member.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (member.position && member.position.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const formatTime = (dateString: string | null) => {
  
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit',
      hour12: true 
    });
  };

  const formatHours = (hours: number) => {
    if (hours === 0) return '0h 0m';
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return `${h}h ${m}m`;
  };

  const getStatusBadge = (status: string) => {
    if (status === 'active') return 'neu-badge-success';
    if (status === 'idle') return 'neu-badge-warning';
    return 'neu-badge-danger';
  };

  if (selectedMember) {
    return <AttendanceDetailView member={selectedMember} onBack={() => setSelectedMember(null)} />;
  }

  return (
    <div className="p-6">
      {error && (
        <div className="neu-card" style={{ marginBottom: '24px', padding: '16px', background: 'linear-gradient(145deg, #fecaca, #fca5a5)', display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <AlertCircle style={{ width: '20px', height: '20px', color: '#7f1d1d', flexShrink: 0, marginTop: '2px' }} />
          <div>
            <p style={{ fontSize: '14px', fontWeight: 700, color: '#7f1d1d', margin: 0, marginBottom: '4px' }}>Error</p>
            <p style={{ fontSize: '13px', color: '#991b1b', margin: 0 }}>{error}</p>
          </div>
        </div>
      )}

      {/* Stats Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '20px', marginBottom: '32px' }}>
        <div className="neu-card-flat" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div className="neu-icon-box-sm" style={{ background: 'linear-gradient(145deg, #93c5fd, #60a5fa)' }}>
              <Users style={{ width: '20px', height: '20px', color: '#1e3a8a' }} />
            </div>
            <h3 className="neu-title" style={{ fontSize: '28px', margin: 0 }}>{stats.totalMembers}</h3>
          </div>
          <p className="neu-text-muted" style={{ margin: 0 }}>Total Members</p>
        </div>

        <div className="neu-card-flat" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div className="neu-icon-box-sm" style={{ background: 'linear-gradient(145deg, #86efac, #6ee7b7)' }}>
              <LogIn style={{ width: '20px', height: '20px', color: '#065f46' }} />
            </div>
            <h3 className="neu-title" style={{ fontSize: '28px', margin: 0 }}>{stats.punchedIn}</h3>
          </div>
          <p className="neu-text-muted" style={{ margin: 0 }}>Punched In</p>
        </div>

        <div className="neu-card-flat" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div className="neu-icon-box-sm" style={{ background: 'linear-gradient(145deg, #fdba74, #fb923c)' }}>
              <LogOut style={{ width: '20px', height: '20px', color: '#7c2d12' }} />
            </div>
            <h3 className="neu-title" style={{ fontSize: '28px', margin: 0 }}>{stats.punchedOut}</h3>
          </div>
          <p className="neu-text-muted" style={{ margin: 0 }}>Punched Out</p>
        </div>

        <div className="neu-card-flat" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div className="neu-icon-box-sm" style={{ background: 'linear-gradient(145deg, #c4b5fd, #a78bfa)' }}>
              <Zap style={{ width: '20px', height: '20px', color: '#5b21b6' }} />
            </div>
            <h3 className="neu-title" style={{ fontSize: '28px', margin: 0 }}>{stats.active}</h3>
          </div>
          <p className="neu-text-muted" style={{ margin: 0 }}>Active Now</p>
        </div>

        <div className="neu-card-flat" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div className="neu-icon-box-sm" style={{ background: 'linear-gradient(145deg, #fde047, #fbbf24)' }}>
              <Moon style={{ width: '20px', height: '20px', color: '#78350f' }} />
            </div>
            <h3 className="neu-title" style={{ fontSize: '28px', margin: 0 }}>{stats.idle}</h3>
          </div>
          <p className="neu-text-muted" style={{ margin: 0 }}>Idle</p>
        </div>

        <div className="neu-card-flat" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div className="neu-icon-box-sm" style={{ background: 'linear-gradient(145deg, #cbd5e1, #94a3b8)' }}>
              <Power style={{ width: '20px', height: '20px', color: '#334155' }} />
            </div>
            <h3 className="neu-title" style={{ fontSize: '28px', margin: 0 }}>{stats.offline}</h3>
          </div>
          <p className="neu-text-muted" style={{ margin: 0 }}>Offline</p>
        </div>
      </div>

      {/* Members Table */}
      <div className="neu-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px', borderBottom: '1px solid rgba(190, 195, 201, 0.3)' }}>
          <div>
            <h3 className="neu-title" style={{ fontSize: '20px', marginBottom: '4px' }}>Attendance Records</h3>
            <p className="neu-text-muted" style={{ margin: 0 }}>{filteredMembers.length} members</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ position: 'relative', width: '250px' }}>
              <Search style={{ position: 'absolute', width: '18px', height: '18px', color: '#64748b', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                placeholder="Search..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="neu-input"
                style={{ width: '100%', paddingLeft: '42px', paddingRight: '12px' }}
              />
            </div>
            <button
              onClick={loadAttendanceData}
              disabled={loading}
              className="neu-btn-accent"
              style={{ padding: '10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <RefreshCw style={{ width: '20px', height: '20px' }} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '48px', textAlign: 'center' }}>
            <div style={{ width: '48px', height: '48px', border: '4px solid #6366f1', borderTopColor: 'transparent', borderRadius: '50%', margin: '0 auto 16px' }} className="animate-spin"></div>
            <p className="neu-text" style={{ fontWeight: 600 }}>Loading attendance...</p>
          </div>
        ) : filteredMembers.length === 0 ? (
          <div style={{ padding: '48px', textAlign: 'center' }}>
            <Users style={{ width: '64px', height: '64px', color: '#cbd5e1', margin: '0 auto 16px' }} />
            <h3 className="neu-title" style={{ fontSize: '18px', marginBottom: '8px' }}>
              {searchQuery ? 'No members found' : 'No attendance data'}
            </h3>
            <p className="neu-text-muted">
              {searchQuery ? 'Try adjusting your search' : 'Attendance data will appear here'}
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="neu-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Position</th>
                  <th>Status</th>
                  <th>Punch In</th>
                  <th>Punch Out</th>
                  <th>Hours</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMembers.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          background: 'linear-gradient(145deg, #7477ff, #5558d9)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'white',
                          fontWeight: 700,
                          fontSize: '16px',
                          boxShadow: '3px 3px 6px rgba(99, 102, 241, 0.4)'
                        }}>
                          {member.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="neu-title" style={{ fontSize: '14px', marginBottom: '2px' }}>{member.name}</p>
                          <p className="neu-text-muted" style={{ fontSize: '12px' }}>{member.email}</p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="neu-text" style={{ fontSize: '14px' }}>{member.position || '-'}</span>
                    </td>
                    <td>
                      <span className={`neu-badge ${getStatusBadge(member.status)}`}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', marginRight: '8px', background: 'currentColor', display: 'inline-block' }}></span>
                        {member.status.charAt(0).toUpperCase() + member.status.slice(1)}
                      </span>
                    </td>
                    <td>
                      <span className="neu-text" style={{ fontSize: '14px', fontWeight: 600 }}>{formatTime(member.punch_in_time)}</span>
                    </td>
                    <td>
                      <span className="neu-text" style={{ fontSize: '14px', fontWeight: 600 }}>{formatTime(member.punch_out_time)}</span>
                    </td>
                    <td>
                      <span style={{ fontSize: '14px', fontWeight: 700, color: '#6366f1' }}>{formatHours(member.today_hours)}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => setSelectedMember({ id: member.id, name: member.name })}
                          className="neu-btn-sm"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                        >
                          <Eye style={{ width: '14px', height: '14px' }} />
                          <span>View</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default AttendancePage;

