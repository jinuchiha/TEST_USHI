import React, { useState, useMemo } from 'react';
import { User, Role, EnrichedCase, ActionType, CRMStatus } from '../../types';
import Card from '../shared/Card';
import { ICONS } from '../../constants';
import { formatCurrency, convertToAED } from '../../utils';
import Avatar from '../shared/Avatar';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS, TABLE_HEAD_CLASS } from '../shared/KpiCell';
import EmptyState from '../shared/EmptyState';
import { useDialogFocus, useFeedback } from '../../src/contexts/FeedbackContext';

interface UserManagementViewProps {
  users: User[];
  cases: EnrichedCase[];
  onAddUser: (name: string, role: Role, password: string, target?: number) => void;
  onRemoveUser: (userId: string) => void;
  onUpdateUser: (userId: string, updatedData: Partial<User>) => Promise<boolean>;
  currentUser: User;
}

const AddUserCard: React.FC<{
  isAddingUser: boolean;
  setIsAddingUser: (isAdding: boolean) => void;
  newUserName: string;
  setNewUserName: (name: string) => void;
  newUserPassword: string;
  setNewUserPassword: (password: string) => void;
  newUserRole: Role;
  setNewUserRole: (role: Role) => void;
  newUserTarget: string;
  setNewUserTarget: (target: string) => void;
  handleAddUser: (e: React.FormEvent) => void;
}> = ({
  isAddingUser,
  setIsAddingUser,
  newUserName,
  setNewUserName,
  newUserPassword,
  setNewUserPassword,
  newUserRole,
  setNewUserRole,
  newUserTarget,
  setNewUserTarget,
  handleAddUser
}) => {
    const [showPassword, setShowPassword] = useState(false);

    return (
  <Card className="mb-6">
    <div className="p-4 flex justify-between items-center cursor-pointer" onClick={() => setIsAddingUser(!isAddingUser)}>
      <h2 className="text-lg font-semibold text-text-primary">Add a user</h2>
      <button type="button" aria-expanded={isAddingUser} className="flex items-center gap-1 text-sm font-medium text-text-primary">
        {isAddingUser ? 'Cancel' : 'Add user'}
        {ICONS.chevronDown(`w-5 h-5 transition-transform ${isAddingUser ? 'rotate-180' : ''}`)}
      </button>
    </div>
    {isAddingUser && (
      <form onSubmit={handleAddUser} className="p-4 border-t border-border">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div className={newUserRole === Role.OFFICER ? "md:col-span-1" : "md:col-span-1"}>
              <label htmlFor="new-user-name" className="block text-sm font-medium text-text-secondary">Name</label>
              <input
                  type="text"
                  id="new-user-name"
                  value={newUserName}
                  onChange={e => setNewUserName(e.target.value)}
                  className="mt-1 block w-full sm:text-sm rounded-md p-2"
                  required
              />
          </div>
          <div className="md:col-span-1">
              <label htmlFor="new-user-password" className="block text-sm font-medium text-text-secondary">Password</label>
              <div className="relative mt-1">
                <input
                    type={showPassword ? 'text' : 'password'}
                    id="new-user-password"
                    value={newUserPassword}
                    onChange={e => setNewUserPassword(e.target.value)}
                    className="block w-full sm:text-sm rounded-md p-2 pr-10"
                    required
                />
                 <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-text-secondary"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                >
                    {showPassword ? ICONS.eyeOff('w-5 h-5') : ICONS.eye('w-5 h-5')}
                </button>
              </div>
          </div>
           <div className="md:col-span-1">
              <label htmlFor="new-user-role" className="block text-sm font-medium text-text-secondary">Role</label>
              <select
                  id="new-user-role"
                  value={newUserRole}
                  onChange={e => setNewUserRole(e.target.value as Role)}
                  className="mt-1 block w-full rounded-md py-2 pl-3 pr-10 sm:text-sm"
              >
                  {Object.values(Role).map(role => (
                      <option key={role} value={role}>{role}</option>
                  ))}
              </select>
          </div>
          {newUserRole === Role.OFFICER && (
               <div className="md:col-span-1">
                  <label htmlFor="new-user-target" className="block text-sm font-medium text-text-secondary">Monthly target (AED)</label>
                  <input
                      type="number"
                      id="new-user-target"
                      value={newUserTarget}
                      onChange={e => setNewUserTarget(e.target.value)}
                      className="mt-1 block w-full sm:text-sm rounded-md p-2"
                      
                  />
              </div>
          )}
           <div className={newUserRole === Role.OFFICER ? "md:col-span-full" : "md:col-span-1"}>
              <HeaderButton primary type="submit" className="w-full justify-center">Add user</HeaderButton>
          </div>
        </div>
      </form>
    )}
  </Card>
)};

/** Matches the server rule (MinLength(6) in server/src/modules/users/dto/create-user.dto.ts). */
const MIN_PASSWORD_LENGTH = 6;

const UserManagementView: React.FC<UserManagementViewProps> = ({ users, cases, onAddUser, onRemoveUser, onUpdateUser, currentUser }) => {
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<Role>(Role.OFFICER);
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserTarget, setNewUserTarget] = useState('');
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const { showToast, confirm } = useFeedback();

  const canManageUsers = currentUser.role === Role.ADMIN || currentUser.role === Role.CEO;

  const handleAddUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageUsers) return;
    if (newUserName.trim() && newUserPassword.trim()) {
      const target = newUserRole === Role.OFFICER ? parseFloat(newUserTarget) : undefined;
      onAddUser(newUserName.trim(), newUserRole, newUserPassword.trim(), target);
      setNewUserName('');
      setNewUserRole(Role.OFFICER);
      setNewUserPassword('');
      setNewUserTarget('');
      setIsAddingUser(false);
    }
  };
  
  const closeResetDialog = () => {
    setResetTarget(null);
    setResetPassword('');
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!resetTarget || resetPassword.length < MIN_PASSWORD_LENGTH) return;
    const target = resetTarget;
    const password = resetPassword;
    closeResetDialog();
    // Success is announced only after the server accepts it; a rejection is reported by the caller.
    if (await onUpdateUser(target.id, { password })) showToast(`Password changed for ${target.name}.`, 'success');
  };

  const handleRemoveUser = async (user: User) => {
    const isConfirmed = await confirm({
      title: `Remove ${user.name}?`,
      message: 'All their cases will be unassigned.',
      confirmText: 'Remove user',
      isDestructive: true,
    });
    if (isConfirmed) onRemoveUser(user.id);
  };
  
  const userStats = useMemo(() => {
    return users.map(user => {
      const userCases = cases.filter(c => c.assignedOfficerId === user.id);
      const activeCases = userCases.filter(c => c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN).length;

      const now = new Date();
      const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const monthlyCollectionsAED = userCases
        .flatMap(c => c.history)
        .filter(a => 
          a.type === ActionType.PAYMENT_RECEIVED && 
          a.officerId === user.id && 
          a.amountPaid &&
          new Date(a.timestamp) >= firstDayOfMonth
        )
        .reduce((sum, a) => {
          const currency = userCases.find(c => c.id === a.caseId)?.loan.currency || 'AED';
          return sum + convertToAED(a.amountPaid!, currency);
        }, 0);
        
      return {
        ...user,
        activeCases,
        monthlyCollectionsAED
      };
    });
  }, [users, cases]);

  const TH_CLASS = `${TABLE_HEAD_CLASS} !px-4 sticky top-0 z-10`;
  const visibleUsers = userStats.filter(u => u.id !== 'unassigned-user-id');
  const resetDialogRef = useDialogFocus<HTMLFormElement>({ isOpen: resetTarget !== null, onClose: closeResetDialog });
  const TD_CLASS = "px-4 py-4 whitespace-nowrap text-sm text-text-primary";

  return (
    <div className="min-h-full flex flex-col">
      <PageHeader
        eyebrow="Admin"
        title="Users"
        meta="Add and remove users, and set roles and officer targets."
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:max-w-md`}>
          <KpiCell label="Total users" value={users.filter(u => u.id !== 'unassigned-user-id').length} />
          <KpiCell label="Officers" value={users.filter(u => u.role === Role.OFFICER).length} />
        </div>
      </PageHeader>

      <div className="flex-1 pt-5">

      {canManageUsers && (
        <div className="animate-fade-in-up">
            <AddUserCard
                isAddingUser={isAddingUser}
                setIsAddingUser={setIsAddingUser}
                newUserName={newUserName}
                setNewUserName={setNewUserName}
                newUserPassword={newUserPassword}
                setNewUserPassword={setNewUserPassword}
                newUserRole={newUserRole}
                setNewUserRole={setNewUserRole}
                newUserTarget={newUserTarget}
                setNewUserTarget={setNewUserTarget}
                handleAddUser={handleAddUser}
            />
        </div>
      )}
      
      <div className="animate-fade-in-up">
        <Card className="!p-0 flex flex-col flex-grow">
            <div className="overflow-auto flex-grow">
            <table className="min-w-full">
                <thead>
                <tr>
                    <th scope="col" className={TH_CLASS}>User</th>
                    <th scope="col" className={TH_CLASS}>Role</th>
                    <th scope="col" className={TH_CLASS}>Active cases</th>
                    <th scope="col" className={TH_CLASS}>Paid this month (AED)</th>
                    <th scope="col" className={TH_CLASS}>Monthly target (AED)</th>
                    {canManageUsers && <th scope="col" className={TH_CLASS}>Actions</th>}
                </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                {visibleUsers.map(user => {
                    const canRemove = canManageUsers && currentUser.id !== user.id && !(user.role === Role.ADMIN && users.filter(u => u.role === Role.ADMIN).length <= 1);
                    return (
                    <tr key={user.id}>
                        <td className={TD_CLASS}>
                        <div className="flex items-center">
                            <Avatar name={user.name} size="sm" />
                            <div className="ml-4">
                            <div className="font-medium text-text-primary">{user.name}</div>
                            </div>
                        </div>
                        </td>
                        <td className={TD_CLASS}>{user.role}</td>
                        <td className={`${TD_CLASS} font-mono`}>{user.role === Role.OFFICER ? user.activeCases : '\u2014'}</td>
                        <td className={`${TD_CLASS} font-mono`}>
                        {user.role === Role.OFFICER ? formatCurrency(user.monthlyCollectionsAED, 'AED') : '\u2014'}
                        </td>
                        <td className={`${TD_CLASS} font-mono`}>
                        {user.role !== Role.OFFICER ? '\u2014' : user.target ? formatCurrency(user.target, 'AED') : <span className="font-sans text-text-tertiary">Not set</span>}
                        </td>
                        {canManageUsers && (
                        <td className={`${TD_CLASS} space-x-2`}>
                            <button 
                            onClick={() => setResetTarget(user)}
                            className="rounded p-1 text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary"
                            title="Reset password"
                            aria-label={`Reset password for ${user.name}`}
                            >
                            {ICONS.settings('w-5 h-5')}
                            </button>
                            <button 
                            onClick={() => handleRemoveUser(user)}
                            disabled={!canRemove}
                            className="rounded p-1 text-text-secondary hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-text-secondary"
                            title={canRemove ? 'Remove user' : 'This user cannot be removed (last admin or yourself).'}
                            aria-label={`Remove ${user.name}`}
                            >
                            {ICONS.trash('w-5 h-5')}
                            </button>
                        </td>
                        )}
                    </tr>
                    );
                })}
                </tbody>
            </table>
            {visibleUsers.length === 0 && <EmptyState title="No users yet" description={canManageUsers ? 'Add the first user above.' : undefined} />}
            </div>
        </Card>
      </div>
      </div>
      {resetTarget && (
        <div className="fixed inset-0 z-[var(--z-overlay)] flex items-center justify-center bg-[var(--color-scrim)] p-4" onClick={closeResetDialog}>
          <form
            ref={resetDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-password-title"
            onSubmit={handleResetPassword}
            onClick={event => event.stopPropagation()}
            className="w-full max-w-sm rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-5 shadow-floating"
          >
            <h2 id="reset-password-title" className="text-[17px] font-semibold text-text-primary">Reset password for {resetTarget.name}</h2>
            <label htmlFor="reset-password-input" className="mt-4 block text-[12px] text-text-tertiary">New password</label>
            <input
              id="reset-password-input"
              type="password"
              autoFocus
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              value={resetPassword}
              onChange={event => setResetPassword(event.target.value)}
              className="mt-1 h-9 w-full rounded-md px-3 text-[13px]"
            />
            <p className="mt-1 text-[12px] text-text-tertiary">At least {MIN_PASSWORD_LENGTH} characters.</p>
            <div className="mt-5 flex justify-end gap-2">
              <HeaderButton type="button" onClick={closeResetDialog}>Cancel</HeaderButton>
              <HeaderButton primary type="submit" disabled={resetPassword.length < MIN_PASSWORD_LENGTH}>Reset password</HeaderButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default UserManagementView;