import { useState, useMemo } from 'react';
import { Pager, usePaged } from '../../ui/Pager';
import { Search, Plus, Car, ShieldCheck, ShieldAlert, Smartphone, FileCheck2, FileSignature } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useFleetData, canEditFleet, driverShiftShort } from '../../lib/fleet';
import { Vehicle } from '../../lib/supabase';
import ViewToggle, { ViewMode } from '../../components/ViewToggle';
import { Main, Table } from '../../ui/Table';
import EntryActions from '../../components/EntryActions';
import VehicleDrawer from '../../components/fleet/VehicleDrawer';
import { EntityLink } from '../../os/EntityLink';
import { usePeek } from '../../os/peek';
import ExportButton from '../../components/fleet/ExportButton';
import { missingInspection, useLegalDocs } from '../../lib/legalDocs';
import { Label } from '../../ui/kit';

interface VehicleDrawerState { vehicle: Vehicle | null; startEditing: boolean }

interface FleetVehiclesPageProps { data?: ReturnType<typeof useFleetData> }

export default function FleetVehiclesPage({ data }: FleetVehiclesPageProps = {}) {
  return data ? <FleetVehiclesPageView data={data} /> : <FleetVehiclesPageWithData />;
}

function FleetVehiclesPageWithData() {
  return <FleetVehiclesPageView data={useFleetData()} />;
}

function FleetVehiclesPageView({ data }: { data: ReturnType<typeof useFleetData> }) {
  const { profile } = useAuth();
  const peek = usePeek();
  const { drivers, vehicles, loading, reload } = data;
  const canEdit = canEditFleet(profile);
  const [view, setView] = useState<ViewMode>('cards');
  const [search, setSearch] = useState('');
  const [vehicleDrawer, setVehicleDrawer] = useState<VehicleDrawerState | null>(null);
  // Kivu Ride's inspection document, uploaded when a car is added.
  const legal = useLegalDocs();
  const seesDocs = profile?.role === 'managing_director' || ['fleet', 'it', 'finance'].includes(profile?.department?.slug ?? '');
  const noInspection = (v: Vehicle) => seesDocs && !legal.loading && missingInspection(v, legal.docs);

  const driversForVehicle = (vehicleId: string) => drivers.filter((d) => d.vehicle_id === vehicleId);

  const filteredVehicles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) =>
      v.plate_number.toLowerCase().includes(q) ||
      driversForVehicle(v.id).some((d) => d.full_name.toLowerCase().includes(q))
    );
  }, [vehicles, drivers, search]);

  const pgFilteredVehicles = usePaged(filteredVehicles, { key: 'cars-cards' });
  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-28 skeleton rounded-xl" />)}</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2.5">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><Car size={16} className="text-blue-600 dark:text-blue-300" /> Vehicles</h2>
          <p className="text-caption text-fg-subtle mt-0.5">Plate, RURA license, device, and documents handed over with each car.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewToggle value={view} onChange={setView} />
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search plate or driver" className="input pl-8 w-full sm:w-52" />
          </div>
          <ExportButton initial="cars" />
          {canEdit && (
            <button onClick={() => setVehicleDrawer({ vehicle: null, startEditing: true })} className="btn-primary flex items-center gap-1.5 whitespace-nowrap">
              <Plus size={14} /> Add Vehicle
            </button>
          )}
        </div>
      </div>

      {view === 'cards' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {pgFilteredVehicles.rows.map((v) => {
            const assigned = driversForVehicle(v.id);
            return (
              <div
                key={v.id}
                onClick={() => setVehicleDrawer({ vehicle: v, startEditing: false })}
                className="card p-4 text-left cursor-pointer hover:shadow-md hover:border-brand/30 transition-all"
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <p className="text-small font-semibold">{v.plate_number}</p>
                  <EntryActions
                    onView={() => setVehicleDrawer({ vehicle: v, startEditing: false })}
                    onEdit={() => setVehicleDrawer({ vehicle: v, startEditing: true })}
                    canEdit={canEdit}
                  />
                </div>
                {(v.make || v.model || v.color) && (
                  <p className="text-caption text-fg-muted mb-2">
                    {[v.make, v.model, v.color].filter(Boolean).join(' · ')}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  <span className={`inline-flex items-center gap-1 text-micro font-medium px-1.5 py-0.5 rounded-full ${
                    v.rura_license_status === 'provided'
                      ? 'text-positive bg-positive/10'
                      : 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-500/10'
                  }`}>
                    {v.rura_license_status === 'provided' ? <ShieldCheck size={9} /> : <ShieldAlert size={9} />}
                    RURA {v.rura_license_status === 'provided' ? 'provided' : 'pending'}
                  </span>
                  {noInspection(v) && <Label tone="danger" icon={FileSignature}>Inspection missing</Label>}
                  {v.device_label && (
                    <span className="inline-flex items-center gap-1 text-micro font-medium text-brand-700 dark:text-brand-300 bg-brand/10 px-1.5 py-0.5 rounded-full">
                      <Smartphone size={9} /> {v.device_label}
                    </span>
                  )}
                  {v.documents.map((doc, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-micro font-medium text-fg-muted bg-inset px-1.5 py-0.5 rounded-full">
                      <FileCheck2 size={9} /> {doc}
                    </span>
                  ))}
                </div>
                <div className="pt-2 border-t border-line-muted ">
                  {assigned.length === 0 ? (
                    <p className="text-micro text-fg-subtle">Unassigned</p>
                  ) : (
                    <p className="text-micro text-fg-muted ">
                      {assigned.map((d) => `${d.full_name} (${driverShiftShort(d)})`).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          <Pager pager={pgFilteredVehicles.pager} noun="cars" className="col-span-full" />
          {filteredVehicles.length === 0 && (
            <div className="card p-10 text-center col-span-full">
              <Car size={26} className="text-fg-subtle mx-auto mb-2" />
              <p className="text-small text-fg-subtle">No vehicles yet.</p>
            </div>
          )}
        </div>
      )}

      {view === 'table' && (
        <Table
          rows={filteredVehicles}
          rowKey={(v) => v.id}
          pageKey="cars-table"
          resetKey={search}
          noun="cars"
          empty={{ icon: Car, title: search ? 'No car matches.' : 'No vehicles yet.' }}
          onRowClick={(v) => peek.open({ type: 'car', id: v.id, label: v.plate_number })}
          columns={[
            {
              key: 'car', header: 'Car',
              cell: (v) => (
                <Main title={<span onClick={(e) => e.stopPropagation()}><EntityLink type="car" id={v.id} label={v.plate_number} className="font-mono" /></span>}
                  sub={[v.make, v.model, v.color].filter(Boolean).join(' · ') || '—'}
                  tags={noInspection(v) ? <Label tone="danger" icon={FileSignature} title="Inspection missing">Inspection</Label> : undefined} />
              ),
            },
            {
              key: 'drivers', header: 'Drivers', hide: 'sm',
              cell: (v) => {
                const assigned = driversForVehicle(v.id);
                return assigned.length === 0 ? <span className="text-fg-subtle">Unassigned</span> : (
                  <div className="min-w-0">
                    <p className="truncate">{assigned.map((d) => d.full_name).join(', ')}</p>
                    <p className="text-caption text-fg-muted truncate">{assigned.map((d) => driverShiftShort(d)).filter(Boolean).join(' · ')}</p>
                  </div>
                );
              },
            },
            { key: 'device', header: 'Device', hide: 'md', cell: (v) => v.device_label ? <span className="text-fg-muted">{v.device_label}</span> : <span className="text-fg-subtle">—</span> },
            {
              key: 'rura', header: 'RURA',
              cell: (v) => v.rura_license_status === 'provided' ? <Label tone="success" icon={ShieldCheck}>Provided</Label> : <Label tone="attention" icon={ShieldAlert}>Pending</Label>,
            },
          ]}
          actions={(v) => (
            <EntryActions
              onView={() => setVehicleDrawer({ vehicle: v, startEditing: false })}
              onEdit={() => setVehicleDrawer({ vehicle: v, startEditing: true })}
              canEdit={canEdit}
            />
          )}
        />
      )}

      {vehicleDrawer && (
        <VehicleDrawer
          vehicle={vehicleDrawer.vehicle}
          startEditing={vehicleDrawer.startEditing}
          canEdit={canEdit}
          onClose={() => setVehicleDrawer(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}
