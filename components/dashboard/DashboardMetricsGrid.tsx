

import React, { useMemo } from 'react';
import { EnrichedCase, CRMStatus, ActionType } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

interface DashboardMetricsGridProps {
    allCases: EnrichedCase[];
}

const DashboardMetricsGrid: React.FC<DashboardMetricsGridProps> = ({ allCases }) => {
    
    const stats = useMemo(() => {
        const now = new Date();
        const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        
        const activeCasesList = allCases.filter(c => c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN);

        const totalOutstanding = activeCasesList.reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);
        
        const allPayments = allCases.flatMap(c => c.history)
            .filter(h => h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid);

        const monthlyCollections = allPayments
            .filter(h => new Date(h.attributionDate || h.timestamp) >= firstDayOfMonth)
            .reduce((sum, h) => {
                const currency = allCases.find(c => c.id === h.caseId)?.loan.currency || 'AED';
                return sum + convertToAED(h.amountPaid!, currency);
            }, 0);
            
        const totalRecoveredAllTime = allPayments.reduce((sum, h) => {
            const currency = allCases.find(c => c.id === h.caseId)?.loan.currency || 'AED';
            return sum + convertToAED(h.amountPaid!, currency);
        }, 0);
        
        const ptpCases = activeCasesList.filter(c => c.crmStatus === CRMStatus.PTP);
        const ptpAmount = ptpCases.reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);

        const workableCases = activeCasesList.filter(c => c.workStatus === 'Work').length;
        const contactableCases = activeCasesList.filter(c => c.contactStatus === 'Contact').length;

        return {
            totalOutstanding,
            monthlyCollections,
            totalRecoveredAllTime,
            ptpAmount,
            activeCases: activeCasesList.length,
            workableCases,
            contactableCases,
        };

    }, [allCases]);
    
    return (
        <div className={`${KPI_GRID_CLASS} grid-cols-2 md:grid-cols-4 xl:grid-cols-7`}>
            <KpiCell label="Outstanding" value={formatCurrency(stats.totalOutstanding, 'AED')} />
            <KpiCell label="Collected this month" value={formatCurrency(stats.monthlyCollections, 'AED')} />
            <KpiCell label="Recovered, all time" value={formatCurrency(stats.totalRecoveredAllTime, 'AED')} />
            <KpiCell label="Promised (PTP)" value={formatCurrency(stats.ptpAmount, 'AED')} />
            <KpiCell label="Active cases" value={stats.activeCases.toLocaleString()} />
            <KpiCell label="Workable" value={stats.workableCases.toLocaleString()} />
            <KpiCell label="Contactable" value={stats.contactableCases.toLocaleString()} />
        </div>
    );
};

export default DashboardMetricsGrid;