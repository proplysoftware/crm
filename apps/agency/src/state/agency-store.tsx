import {
  createContext,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
  useContext,
  useState,
} from "react"

import { type ComplaintRecord, INITIAL_COMPLAINTS } from "../data/complaints"
import { type ComplianceRecord, INITIAL_COMPLIANCE_RECORDS } from "../data/compliance"
import { type ContractorRecord, INITIAL_CONTRACTORS } from "../data/contractors"
import {
  INITIAL_LETTINGS_APPLICANTS,
  type LettingsApplicantRecord,
} from "../data/lettings-applicants"
import { INITIAL_MAINTENANCE_ISSUES, type MaintenanceIssueRecord } from "../data/maintenance"
import { INITIAL_PEOPLE, type PersonRecord } from "../data/people"
import { INITIAL_SALES_APPLICANTS, type SalesApplicantRecord } from "../data/sales-applicants"
import { INITIAL_SALES_OFFERS, type SalesOfferRecord } from "../data/sales-offers"
import {
  type EventFollowUpItem,
  INITIAL_FOLLOW_UPS,
  INITIAL_TASKS,
  type TaskItem,
} from "../data/tasks"
import { INITIAL_TENANCIES, type TenancyRecord } from "../data/tenancies"

export interface AgencyWorkflowsContextValue {
  salesApplicants: SalesApplicantRecord[]
  setSalesApplicants: Dispatch<SetStateAction<SalesApplicantRecord[]>>
  salesOffers: SalesOfferRecord[]
  setSalesOffers: Dispatch<SetStateAction<SalesOfferRecord[]>>
  lettingsApplicants: LettingsApplicantRecord[]
  setLettingsApplicants: Dispatch<SetStateAction<LettingsApplicantRecord[]>>
  tenancies: TenancyRecord[]
  setTenancies: Dispatch<SetStateAction<TenancyRecord[]>>
  maintenanceIssues: MaintenanceIssueRecord[]
  setMaintenanceIssues: Dispatch<SetStateAction<MaintenanceIssueRecord[]>>
  complianceRecords: ComplianceRecord[]
  setComplianceRecords: Dispatch<SetStateAction<ComplianceRecord[]>>
  contractors: ContractorRecord[]
  setContractors: Dispatch<SetStateAction<ContractorRecord[]>>
  people: PersonRecord[]
  setPeople: Dispatch<SetStateAction<PersonRecord[]>>
  tasks: TaskItem[]
  setTasks: Dispatch<SetStateAction<TaskItem[]>>
  followUps: EventFollowUpItem[]
  setFollowUps: Dispatch<SetStateAction<EventFollowUpItem[]>>
  complaints: ComplaintRecord[]
  setComplaints: Dispatch<SetStateAction<ComplaintRecord[]>>
}

const AgencyWorkflowsContext = createContext<AgencyWorkflowsContextValue | null>(null)

export function AgencyWorkflowsProvider({ children }: { children: ReactNode }): ReactElement {
  const [salesApplicants, setSalesApplicants] =
    useState<SalesApplicantRecord[]>(INITIAL_SALES_APPLICANTS)
  const [salesOffers, setSalesOffers] = useState<SalesOfferRecord[]>(INITIAL_SALES_OFFERS)
  const [lettingsApplicants, setLettingsApplicants] = useState<LettingsApplicantRecord[]>(
    INITIAL_LETTINGS_APPLICANTS,
  )
  const [tenancies, setTenancies] = useState<TenancyRecord[]>(INITIAL_TENANCIES)
  const [maintenanceIssues, setMaintenanceIssues] = useState<MaintenanceIssueRecord[]>(
    INITIAL_MAINTENANCE_ISSUES,
  )
  const [complianceRecords, setComplianceRecords] = useState<ComplianceRecord[]>(
    INITIAL_COMPLIANCE_RECORDS,
  )
  const [contractors, setContractors] = useState<ContractorRecord[]>(INITIAL_CONTRACTORS)
  const [people, setPeople] = useState<PersonRecord[]>(INITIAL_PEOPLE)
  const [tasks, setTasks] = useState<TaskItem[]>(INITIAL_TASKS)
  const [followUps, setFollowUps] = useState<EventFollowUpItem[]>(INITIAL_FOLLOW_UPS)
  const [complaints, setComplaints] = useState<ComplaintRecord[]>(INITIAL_COMPLAINTS)

  return (
    <AgencyWorkflowsContext.Provider
      value={{
        salesApplicants,
        setSalesApplicants,
        salesOffers,
        setSalesOffers,
        lettingsApplicants,
        setLettingsApplicants,
        tenancies,
        setTenancies,
        maintenanceIssues,
        setMaintenanceIssues,
        complianceRecords,
        setComplianceRecords,
        contractors,
        setContractors,
        people,
        setPeople,
        tasks,
        setTasks,
        followUps,
        setFollowUps,
        complaints,
        setComplaints,
      }}
    >
      {children}
    </AgencyWorkflowsContext.Provider>
  )
}

export function useAgencyWorkflows(): AgencyWorkflowsContextValue {
  const value = useContext(AgencyWorkflowsContext)
  if (!value) {
    throw new Error("AgencyWorkflowsContext is missing")
  }
  return value
}
